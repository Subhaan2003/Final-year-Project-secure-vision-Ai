"""Test tools. Everything runs on this computer (127.0.0.1): a local RTSP server plays the cameras, a small
web server plays the backend, and fake_tailscale.py plays Tailscale. No real camera, no internet and no
backend/.env."""

import base64
import hashlib
import hmac
import json
import secrets
import socket
import subprocess
import sys
import threading
import time
from collections.abc import Callable, Iterator
from fractions import Fraction
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, ClassVar, cast

import av
import httpx
import numpy as np
import pytest

from securevision_onprem.api import BackendApi
from securevision_onprem.camera import Waits
from securevision_onprem.detection import Detector
from securevision_onprem.get_mediamtx import PROGRAM
from securevision_onprem.live import LiveVideo
from securevision_onprem.models import Connection
from securevision_onprem.service import Service, Timing

USER = "viewer"
PASSWORD = "Cam-p@ss#1&x"  # with characters that are special in an address
ODD_PASSWORD = "a:b/c?d%41 é"  # the test server takes these only as a hash, and then only with Basic login
TOKEN = "machine-token-0123456789"
WEB = "https://web.example.com"
FAST = Timing(jobs=0.2, cameras=0.2, status=0.3, first_retry=0.2, longest_retry=0.5, wrong_token=0.5,
              waits=Waits(normal=(0.3, 0.5), wrong_login=(0.3, 0.5), good_after=1, read_timeout=2))


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def wait_for(check: Callable[[], Any], seconds: float = 15, what: str = "") -> Any:
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        result = check()
        if result:
            return result
        time.sleep(0.05)
    raise AssertionError(f"Not within {seconds} s: {what or check}")


class CameraServer:
    """An RTSP server with a login. Paths: /h264 (with sound), /small (other size and rate), /upright, /h265,
    and /turning, which changes its shape with `turned`."""

    STREAMS: ClassVar = {"h264": ("libx264", 320, 240, 10), "small": ("libx264", 176, 144, 7), "upright": ("libx264", 144, 176, 7), "h265": ("libx265", 320, 240, 10)}
    TURNING = "turning"

    def __init__(self, folder: Path, basic: bool = False) -> None:
        self.port, self.api_port = free_port(), free_port()
        self._config = folder / f"camera-{self.port}.yml"
        hashed = "sha256:" + base64.b64encode(hashlib.sha256(ODD_PASSWORD.encode()).digest()).decode()
        allowed = [{"user": "pub", "pass": "pub", "permissions": [{"action": "publish"}, {"action": "api"}]},
                   {"user": ("sha256:" + base64.b64encode(hashlib.sha256(USER.encode()).digest()).decode()) if basic else USER, "pass": hashed if basic else PASSWORD, "permissions": [{"action": "read"}]}]
        self._config.write_text(json.dumps({  # JSON is also YAML
            "rtmp": False, "webrtc": False, "srt": False, "moq": False, "hls": False, "api": True,
            "apiAddress": f"127.0.0.1:{self.api_port}", "rtspAddress": f"127.0.0.1:{self.port}",
            "rtspTransports": ["tcp"], "rtspAuthMethods": ["basic" if basic else "digest"], "authInternalUsers": allowed,
            "paths": {"all_others": {}}}), encoding="utf-8")
        self._process: subprocess.Popen[bytes] | None = None
        self._running = threading.Event()
        self._threads: list[threading.Thread] = []
        self.turned = threading.Event()

    def start(self, *streams: str) -> None:
        self._process = subprocess.Popen([PROGRAM, self._config], stdout=subprocess.DEVNULL,
                                         stderr=subprocess.DEVNULL)
        self._running.set()
        wait_for(self._listening, what="RTSP server")
        for name in streams or self.STREAMS:
            thread = threading.Thread(target=self._turn if name == self.TURNING else self._publish, args=(name,), daemon=True)
            thread.start()
            self._threads.append(thread)
        wait_for(lambda: self._ready(len(streams or self.STREAMS)), what="test video")

    def _listening(self) -> bool:
        assert self._process is not None and self._process.poll() is None, "MediaMTX did not start"
        try:
            socket.create_connection(("127.0.0.1", self.port), timeout=1).close()
            return True
        except OSError:
            return False

    def _api(self, what: str) -> list[dict[str, Any]]:
        try:
            return list(httpx.get(f"http://127.0.0.1:{self.api_port}/v3/{what}/list", auth=("pub", "pub")).json()["items"])
        except httpx.HTTPError:
            return []

    def _ready(self, count: int) -> bool:
        return sum(bool(p["ready"]) for p in self._api("paths")) == count

    def viewers(self) -> int:
        """How many connections watch a camera right now."""
        return sum(s["state"] == "read" for s in self._api("rtspsessions"))

    def _publish(self, name: str) -> None:
        codec, width, height, rate = self.STREAMS[name]
        try:
            out = av.open(f"rtsp://pub:pub@127.0.0.1:{self.port}/{name}", "w", format="rtsp",
                          options={"rtsp_transport": "tcp"})
            options = {"preset": "ultrafast", "tune": "zerolatency"}
            if codec == "libx265":
                options["x265-params"] = "log-level=none"
            video = cast(av.VideoStream, out.add_stream(codec, rate=rate, options=options))
            context = video.codec_context
            context.width, context.height, context.pix_fmt, context.gop_size = width, height, "yuv420p", rate
            sound = out.add_stream("aac", rate=48000) if name == "h264" else None
            start, n, samples = time.monotonic(), 0, 0
            while self._running.is_set():
                frame = av.VideoFrame.from_ndarray(np.full((height, width, 3), n % 255, np.uint8), format="bgr24")
                frame.pts, frame.time_base = n, Fraction(1, rate)
                out.mux(video.encode(frame))
                while sound and samples / 48000 < (n + 1) / rate:
                    quiet = av.AudioFrame.from_ndarray(np.zeros((2, 1024), np.float32), format="fltp", layout="stereo")
                    quiet.sample_rate, quiet.pts = 48000, samples
                    samples += 1024
                    out.mux(sound.encode(quiet))
                n += 1
                time.sleep(max(0, start + n / rate - time.monotonic()))
        except (av.FFmpegError, OSError):
            pass  # the server was stopped

    def _turn(self, name: str) -> None:
        """A phone that is turned while it sends: other sizes in the same connection."""
        def encoder(width: int, height: int) -> av.VideoCodecContext:
            made = av.CodecContext.create("libx264", "w")
            made.width, made.height, made.pix_fmt, made.gop_size = width, height, "yuv420p", 10
            made.time_base, made.framerate = Fraction(1, 10), Fraction(10, 1)
            made.options = {"preset": "ultrafast", "tune": "zerolatency", "x264-params": "repeat-headers=1"}
            return made

        try:
            out = av.open(f"rtsp://pub:pub@127.0.0.1:{self.port}/{name}", "w", format="rtsp", options={"rtsp_transport": "tcp"})
            video = out.add_stream("libx264", rate=10)
            video.codec_context.width, video.codec_context.height, video.codec_context.pix_fmt = 320, 240, "yuv420p"
            shapes, start, n, was = (encoder(320, 240), encoder(240, 320)), time.monotonic(), 0, False
            while self._running.is_set():
                now = self.turned.is_set()
                used = shapes[now]
                frame = av.VideoFrame.from_ndarray(np.full((used.height, used.width, 3), n % 255, np.uint8), format="bgr24")
                frame.pts, frame.time_base = n, Fraction(1, 10)
                if now != was:
                    frame.pict_type = cast(Any, 1)  # start with a complete picture
                was = now
                for packet in used.encode(frame):
                    packet.stream = video
                    out.mux(packet)
                n += 1
                time.sleep(max(0, start + n / 10 - time.monotonic()))
        except (av.FFmpegError, OSError):
            pass  # the server was stopped

    def stop(self) -> None:
        """Like pulling the plug."""
        self._running.clear()
        if self._process:
            self._process.kill()
            self._process.wait()
            self._process = None
        for thread in self._threads:
            thread.join(5)
        self._threads = []

    def connection(self, path: str = "h264", password: str = PASSWORD) -> Connection:
        return Connection(f"rtsp://127.0.0.1:{self.port}/{path}", USER, password)


@pytest.fixture(scope="session")
def cameras(tmp_path_factory: pytest.TempPathFactory) -> Iterator[CameraServer]:
    if not PROGRAM.exists():
        pytest.exit("The test camera is missing. Run: python -m securevision_onprem.get_mediamtx", returncode=2)
    server = CameraServer(tmp_path_factory.mktemp("cameras"))
    server.start()
    yield server
    server.stop()


@pytest.fixture
def own_cameras(tmp_path: Path) -> Iterator[CameraServer]:
    """A server that the test may switch off."""
    server = CameraServer(tmp_path)
    yield server
    server.stop()


class FakeBackend:
    """The machine API. `knows_codec`: migration 0007 is there. `knows_video`: 0008 too. `strict`: refuses
    unknown fields."""

    def __init__(self, knows_codec: bool = True, strict: bool = False, knows_video: bool = True) -> None:
        self.knows_codec, self.strict, self.knows_video = knows_codec, strict, knows_video
        self.stream_tokens: dict[str, dict[str, Any]] = {}
        self.stream_checks: list[str] = []  # every token that the service asked about
        self.token = TOKEN
        self.cameras: list[dict[str, Any]] = []
        self.jobs: list[dict[str, Any]] = []
        self.results: list[tuple[str, dict[str, Any]]] = []
        self.reports: list[dict[str, Any]] = []
        self.report_times: list[float] = []
        self.refused = 0
        self.error = 0  # answer everything with this error
        self.port = free_port()
        self._server: ThreadingHTTPServer | None = None

    def start(self) -> None:
        backend = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args: Any) -> None:
                pass

            def _answer(self) -> None:
                body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or "null")
                status, data = backend._answer(self.command, self.path, self.headers.get("Authorization", ""), body)
                raw = b"" if status == 204 else json.dumps(data).encode()
                self.send_response(status)
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

            do_GET = do_POST = _answer

        self._server = ThreadingHTTPServer(("127.0.0.1", self.port), Handler)
        threading.Thread(target=self._server.serve_forever, args=(0.05,), daemon=True).start()

    def stop(self) -> None:
        if self._server:
            self._server.shutdown()
            self._server.server_close()
            self._server = None

    def _answer(self, method: str, path: str, auth: str, body: Any) -> tuple[int, Any]:
        if self.error:
            return self.error, {}
        if auth != f"Bearer {self.token}":
            return 401, {}
        path = path.removeprefix("/api/v1/machine")
        if (method, path) == ("GET", "/cameras"):
            return 200, {"items": self.cameras} | ({"web_origin": WEB} if self.knows_video else {})
        if (method, path) == ("GET", "/jobs"):
            return 200, {"items": self.jobs}
        if (method, path) == ("POST", "/status"):
            known = {"cameras", "software_version"} | ({"viewing_url"} if self.knows_video else set())
            if not all(map(self._accepts, body["cameras"])) or (self.strict and not set(body) <= known):
                self.refused += 1
                return 422, {}
            self.reports.append(body)
            self.report_times.append(time.monotonic())
            return 200, {"updated": len(body["cameras"]), "ignored": 0}
        if (method, path) == ("POST", "/stream-access") and self.knows_video:
            return 200, self._stream_access(**body)
        if method == "POST" and path.startswith("/jobs/"):
            if not self._accepts(body):
                self.refused += 1
                return 422, {}
            job_id = path.split("/")[2]
            if job_id not in [j["id"] for j in self.jobs]:
                return 404, {}
            self.jobs = [j for j in self.jobs if j["id"] != job_id]
            self.results.append((job_id, body))
            return 204, None
        return 404, {}

    def _stream_access(self, token: str, camera_id: str) -> dict[str, Any]:
        """Like stream_access() in the real backend."""
        self.stream_checks.append(token)
        grant = self.stream_tokens.get(token)
        left = grant["ends"] - time.monotonic() if grant else 0
        if not grant or grant["camera"] != camera_id or left <= 0:
            return {"allowed": False, "reason": "invalid", "expires_in": 0, "viewer": None}
        if next(c for c in self.cameras if c["id"] == camera_id)["privacy_mode"]:
            return {"allowed": False, "reason": "privacy", "expires_in": 0, "viewer": None}
        return {"allowed": True, "reason": None, "expires_in": left, "viewer": grant["viewer"]}

    def watch(self, camera_id: str, viewer: str = "browser 1", seconds: float = 300) -> str:
        """A live-view token, made like new_stream_token() in the real backend."""
        value = secrets.token_urlsafe(32)
        key = hashlib.sha256(self.token.encode()).hexdigest().encode()
        token = f"{value}.{hmac.new(key, f'live:{camera_id}:{value}'.encode(), hashlib.sha256).hexdigest()[:32]}"
        self.stream_tokens[token] = {"camera": camera_id, "viewer": viewer, "ends": time.monotonic() + seconds}
        return token

    def sign_out(self, viewer: str = "browser 1") -> None:
        """Sign-out and deactivation: in the real backend both delete the tokens."""
        self.stream_tokens = {t: g for t, g in self.stream_tokens.items() if g["viewer"] != viewer}

    def _accepts(self, item: dict[str, Any]) -> bool:
        known = {"camera_id", "health"} | ({"unsupported_codec"} if self.knows_codec else set())
        return item["health"] in ("ok", "no_response", "auth_failed") and (not self.strict or set(item) <= known)

    def add(self, name: str, connection: Connection, privacy: bool = False, camera_id: str = "") -> dict[str, Any]:
        camera = {"id": camera_id or name, "name": name, "privacy_mode": privacy, "rtsp_url": connection.url,
                  "username": connection.username, "password": connection.password,
                  "ai_features": {"person_tracking": True}, "sensitivity": "medium", "face_obscured": False,
                  "zones": []}
        self.cameras = [*self.cameras, camera]
        return camera

    def add_job(self, job_id: str, camera_id: str, connection: Connection, kind: str = "test") -> None:
        self.jobs = [*self.jobs, {"id": job_id, "camera_id": camera_id, "kind": kind, "rtsp_url": connection.url,
                                  "username": connection.username, "password": connection.password}]

    def last(self) -> dict[str, dict[str, Any]]:
        """The newest status report, by camera."""
        return {c["camera_id"]: c for c in self.reports[-1]["cameras"]} if self.reports else {}

    def health(self, camera_id: str) -> str | None:
        return self.last().get(camera_id, {}).get("health")

    def result(self, job_id: str) -> dict[str, Any] | None:
        return dict(self.results).get(job_id)


@pytest.fixture
def backend() -> Iterator[FakeBackend]:
    server = FakeBackend()
    server.start()
    yield server
    server.stop()


@pytest.fixture
def run() -> Iterator[Callable[..., Service]]:
    """Starts a service for a backend; every service is stopped at the end."""
    services = []

    def start(backend: FakeBackend, detector: Detector | None = None, timing: Timing = FAST,
              live: Callable[[BackendApi], LiveVideo] | None = None) -> Service:
        api = BackendApi(f"http://127.0.0.1:{backend.port}", TOKEN, timeout=3)
        service = Service(api, detector, timing, live(api) if live else None)
        service.start()
        services.append(service)
        return service

    yield start
    assert all([s.stop() for s in services])


class FakeTailscale:
    """Settings of tests/fake_tailscale.py, which behaves like the real program."""

    NAME = "home-video.example.ts.net"

    def __init__(self, folder: Path) -> None:
        self.folder = folder
        folder.mkdir(exist_ok=True)
        self.command = [sys.executable, str(Path(__file__).parent / "fake_tailscale.py"), str(folder)]
        self.set()

    def set(self, state: str = "Running", allowed: tuple[str, ...] = ("https", "funnel"), busy: bool = False) -> None:
        temporary = self.folder / "new"
        temporary.write_text(json.dumps({"busy": busy, "status": {"BackendState": state, "Self": {
            "DNSName": f"{self.NAME}.", "CapMap": dict.fromkeys(allowed)}}}))
        temporary.replace(self.folder / "tailscaled.json")

    def public(self) -> str | None:
        """Where the public address leads to right now, or None while it is closed."""
        done = subprocess.run([*self.command, "funnel", "status", "--json"], capture_output=True, text=True, check=True)
        proxies = [h["Proxy"] for f in json.loads(done.stdout).get("Foreground", {}).values()
                   for w in f["Web"].values() for h in w["Handlers"].values()]
        return proxies[0] if proxies else None


@pytest.fixture
def tailscale(tmp_path: Path) -> FakeTailscale:
    return FakeTailscale(tmp_path / "tailscale")


def programs(text: str) -> dict[int, str]:
    """All running programs with this text in their command line: number and command line."""
    if sys.platform == "win32":
        script = ("[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process | "
                  "ForEach-Object { \"$($_.ProcessId)`t$($_.CommandLine)\" }")
        out = subprocess.run(["powershell", "-NoProfile", "-Command", script], capture_output=True, encoding="utf-8",
                             errors="replace", check=True).stdout
        lines = [line.split("\t", 1) for line in out.splitlines() if "\t" in line]
    else:
        lines = []
        for folder in Path("/proc").glob("[0-9]*"):
            try:
                lines.append([folder.name, (folder / "cmdline").read_bytes().replace(b"\0", b" ").decode(errors="replace")])
            except OSError:
                continue
    return {int(pid): line for pid, line in lines if text in line}
