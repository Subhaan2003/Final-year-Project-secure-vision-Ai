"""MediaMTX, the streaming gateway: takes the video of a camera and cuts it into small files (HLS) for browsers.

It listens on this computer only, and only with a password that is new at every start and known to nobody else.
Cameras are added while it runs, so their addresses and passwords are in no file. Its own messages are thrown
away, because they may contain addresses.
"""

import base64
import hashlib
import json
import logging
import re
import secrets
import socket
import subprocess
import threading
import time
from pathlib import Path

import httpx

from securevision_onprem import children
from securevision_onprem.models import Connection

log = logging.getLogger(__name__)

CONFIG_FILE = "mediamtx.json"
START_TIMEOUT = 10.0
# MediaMTX answers the first question only when it has video, or after this long.
CAMERA_TIMEOUT = 10
TRY_AGAIN = 3.0
LARGEST_PIECE = 30_000_000
_SESSION = re.compile(r"\?session=[0-9a-f-]+")
_PIECE = re.compile(r"[A-Za-z0-9]{1,40}_video\d{1,3}_[a-z]{1,8}\d{0,12}\.mp4")


class NotReady(Exception):
    """There is no video (yet). Has no text on purpose."""


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class MediaMTX:
    def __init__(self, program: Path, folder: Path) -> None:
        self._program = program
        self._config = folder / CONFIG_FILE
        self._process: subprocess.Popen[bytes] | None = None
        self._http: httpx.Client | None = None
        self._api = self.hls = ""

    def start(self) -> bool:
        """Call it from a thread that lives as long as MediaMTX should."""
        self.stop()
        password = secrets.token_hex(24)
        api, hls = _free_port(), _free_port()
        self._config.write_text(json.dumps({  # JSON is also YAML
            "logLevel": "error", "logDestinations": ["stdout"],
            "rtsp": False, "rtmp": False, "webrtc": False, "srt": False, "moq": False,
            "api": True, "apiAddress": f"127.0.0.1:{api}",
            "hls": True, "hlsAddress": f"127.0.0.1:{hls}", "hlsAllowOrigins": [], "hlsVariant": "fmp4",
            "hlsSegmentDuration": "1s", "hlsSegmentCount": 7,
            "authInternalUsers": [{
                "user": "gate", "ips": ["127.0.0.1"],
                "pass": "sha256:" + base64.b64encode(hashlib.sha256(password.encode()).digest()).decode(),
                "permissions": [{"action": "read"}, {"action": "api"}]}],
        }), encoding="utf-8")
        self._api, self.hls = f"http://127.0.0.1:{api}/v3", f"http://127.0.0.1:{hls}"
        self._http = httpx.Client(auth=("gate", password), timeout=CAMERA_TIMEOUT + 5, follow_redirects=True,
                                  trust_env=False)
        self._process = children.start([self._program, self._config])
        deadline = time.monotonic() + START_TIMEOUT
        while time.monotonic() < deadline and self.running():
            try:
                if self._http.get(f"{self._api}/config/global/get", timeout=2).is_success:
                    return True
            except httpx.HTTPError:
                time.sleep(0.1)
        self.stop()
        return False

    def running(self) -> bool:
        return self._process is not None and self._process.poll() is None

    def stop(self) -> None:
        if self._process:
            children.end(self._process)
            self._process = None
        if self._http:
            self._http.close()
            self._http = None
        self._config.unlink(missing_ok=True)

    def add(self, name: str, connection: Connection) -> bool:
        return self._call("POST", f"{self._api}/config/paths/add/{name}", {
            "source": connection.url_with_login(), "rtspTransport": "tcp", "sourceOnDemand": True,
            "sourceOnDemandStartTimeout": f"{CAMERA_TIMEOUT}s"})

    def remove(self, name: str) -> None:
        """Closes the connection to the camera at once."""
        self._call("DELETE", f"{self._api}/config/paths/delete/{name}", timeout=3)

    def _call(self, method: str, url: str, body: dict[str, object] | None = None, timeout: float = 5) -> bool:
        try:
            return self._http is not None and self._http.request(method, url, json=body, timeout=timeout).is_success
        except (httpx.HTTPError, RuntimeError):  # RuntimeError: it was closed in the meantime
            return False

    def get(self, url: str) -> bytes:
        try:
            if self._http is None:
                raise NotReady
            with self._http.stream("GET", url) as answer:
                if not answer.is_success:
                    raise NotReady
                data = b""
                for part in answer.iter_bytes():
                    data += part
                    if len(data) > LARGEST_PIECE:
                        raise NotReady
                return data
        except (httpx.HTTPError, RuntimeError):
            raise NotReady from None


class Feed:
    """The live video of one camera, open while somebody watches. `state`: starting, live or refused."""

    def __init__(self, mediamtx: MediaMTX, connection: Connection, picture_format: bytes | None) -> None:
        self.connection = connection
        self.picture_format = picture_format  # what the camera sent when this was opened
        self.started = time.monotonic()
        self.state = "starting"
        self._mediamtx = mediamtx
        self._name = f"c{secrets.token_hex(8)}"
        self._base = f"{mediamtx.hls}/{self._name}"
        self._playlist = ""  # with MediaMTX's own session, which viewers never see
        self._session = ""
        self._pieces: dict[str, None] = {}  # files that were in a playlist, oldest first
        self._closed, self._look_again = threading.Event(), threading.Event()
        self._lock = threading.Lock()
        threading.Thread(target=self._run, name="feed", daemon=True).start()

    def close(self) -> None:
        self._closed.set()
        self._look_again.set()
        self._mediamtx.remove(self._name)

    def _run(self) -> None:
        if not self._mediamtx.add(self._name, self.connection):
            self.state = "refused"
        while not self._closed.is_set():
            self._look_again.clear()
            try:
                main = self._mediamtx.get(f"{self._base}/index.m3u8").decode("utf-8", "replace")
                # The first address that is not a comment is the video; sound is a separate list and is never used.
                video = next(line for line in main.splitlines() if line and not line.startswith("#"))
                session = _SESSION.search(video)
                with self._lock:
                    self._playlist = f"{self._base}/{video}"
                    self._session = session[0] if session else ""
                self.state = "live"
                self._look_again.wait()
                continue
            except (NotReady, StopIteration):
                self.state = "refused"
            self._closed.wait(TRY_AGAIN)
        self._mediamtx.remove(self._name)  # also when close() came before add() was ready

    def _lost(self) -> None:
        """The camera dropped the connection, so MediaMTX starts a new list."""
        self.state = "starting"
        self._look_again.set()

    def playlist(self) -> bytes:
        if self.state != "live":
            raise NotReady
        try:
            text = self._mediamtx.get(self._playlist).decode("utf-8", "replace")
        except NotReady:
            self._lost()
            raise
        text = _SESSION.sub("", text)
        with self._lock:
            for name in _PIECE.findall(text):
                self._pieces.pop(name, None)
                self._pieces[name] = None
            while len(self._pieces) > 40:
                del self._pieces[next(iter(self._pieces))]
        return text.encode()

    def piece(self, name: str) -> bytes:
        """Only files of this camera's own video list; anything else does not exist."""
        with self._lock:
            if name not in self._pieces:
                raise NotReady
        return self._mediamtx.get(f"{self._base}/{name}{self._session}")
