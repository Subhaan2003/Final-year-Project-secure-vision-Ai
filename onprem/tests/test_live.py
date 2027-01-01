"""Live video from a local RTSP stream through MediaMTX and the gate, as a browser gets it. Requests are sent
exactly as written (http.client), so that strange addresses really arrive."""

import functools
import http.client
import io
import json
import re
import socket
import time
import uuid
from collections.abc import Callable
from dataclasses import replace
from pathlib import Path
from typing import Any

import av
import httpx
import pytest

from securevision_onprem import mediamtx as mediamtx_module
from securevision_onprem import tailscale as ts
from securevision_onprem.access import Rules
from securevision_onprem.api import BackendApi
from securevision_onprem.get_mediamtx import PROGRAM
from securevision_onprem.live import MEDIAMTX_FAILED, NO_MEDIAMTX, OLD_BACKEND, Limits, LiveVideo
from securevision_onprem.models import Connection
from securevision_onprem.service import Service
from tests.conftest import (
    PASSWORD,
    TOKEN,
    USER,
    WEB,
    CameraServer,
    FakeBackend,
    FakeTailscale,
    free_port,
    programs,
    wait_for,
)

GATE, LAWN = "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"
OTHER = "33333333-3333-4333-8333-333333333333"
RULES = Rules(check_again=0.5, without_backend=2, backend_retry=0.2)
PACE = ts.Pace(look=0.3, settle=0.5)
LIMITS = Limits(viewer_gone=1.5, rules=RULES, pace=PACE)
ADDRESS = f"https://{FakeTailscale.NAME}"


class Home:
    """The service with live video, and the requests of browsers to its gate."""

    def __init__(self, service: Service, live: LiveVideo, backend: FakeBackend) -> None:
        self.service, self.live, self.backend = service, live, backend

    def ask(self, path: str, token: str | None = None, method: str = "GET", **headers: str) -> tuple[int, bytes, dict[str, str]]:
        connection = http.client.HTTPConnection("127.0.0.1", self.live.gate.port, timeout=10)
        try:
            connection.putrequest(method, path, skip_accept_encoding=True)
            for name, value in ({"Authorization": f"Bearer {token}"} if token else {} ) .items() | headers.items():
                connection.putheader(name.replace("_", "-"), value)
            connection.endheaders()
            answer = connection.getresponse()
            return answer.status, answer.read(), dict(answer.getheaders())
        finally:
            connection.close()

    def code(self, path: str, token: str | None = None, **headers: str) -> tuple[int, str]:
        status, body, _ = self.ask(path, token, **headers)
        return status, json.loads(body).get("error", {}).get("code", "") if body.startswith(b"{") else ""

    def state(self, camera: str, token: str) -> str:
        status, body, _ = self.ask(f"/cameras/{camera}/session", token)
        return str(json.loads(body)["state"]) if status == 200 else f"{status}"

    def play(self, camera: str, token: str) -> list[str]:
        """Opens the video like the web player does. Returns the names in the list: first the head, then the pieces."""
        wait_for(lambda: self.state(camera, token) == "live", what="live video")
        status, body, _ = self.ask(f"/cameras/{camera}/video.m3u8", token)
        assert status == 200
        return re.findall(r'(?:URI=")?([^"\s]+\.mp4)', body.decode())

    def size(self, camera: str, token: str, names: list[str], piece: int = -1) -> tuple[int, int]:
        data = b"".join(self.ask(f"/cameras/{camera}/{n}", token)[1] for n in (names[0], names[piece]))
        with av.open(io.BytesIO(data), mode="r") as video:
            assert [s.type for s in video.streams] == ["video"]  # no sound
            frame = list(video.decode(video=0))[-1]
            return frame.width, frame.height


type StartHome = Callable[..., Home]


@pytest.fixture
def home(run: Callable[..., Service], backend: FakeBackend, tailscale: FakeTailscale, tmp_path: Path,
         monkeypatch: pytest.MonkeyPatch) -> StartHome:
    def start(backend: FakeBackend = backend, limits: Limits = LIMITS, program: Path = PROGRAM,
              command: list[str] | None = tailscale.command, **options: Any) -> Home:
        made: list[LiveVideo] = []

        def live(api: BackendApi) -> LiveVideo:
            made.append(LiveVideo(api, TOKEN, tmp_path, program, command, limits))
            return made[0]

        def reaches_us(self: ts.PublicAddress, address: str) -> bool:  # the name does not exist, so go there directly
            return address == ADDRESS and httpx.get(f"http://127.0.0.1:{self._port}/hello").text == self._hello

        monkeypatch.setattr(ts.PublicAddress, "_reaches_us", reaches_us)
        return Home(run(backend, live=live, **options), made[0], backend)

    return start


def test_from_the_camera_to_the_browser(cameras: CameraServer, backend: FakeBackend, home: StartHome, tailscale: FakeTailscale) -> None:
    backend.add("Gate", cameras.connection("h264"), camera_id=GATE)
    h = home()
    wait_for(lambda: backend.reports and backend.reports[-1].get("viewing_url") == ADDRESS, what="address reported")
    wait_for(lambda: h.service.summary()["live_video"] == "Ready")
    assert tailscale.public() == f"http://127.0.0.1:{h.live.gate.port}"
    wait_for(lambda: cameras.viewers() == 1)  # only the service itself: nobody watches yet
    token = backend.watch(GATE)
    names = h.play(GATE, token)
    assert len(names) >= 2 and h.size(GATE, token, names) == (320, 240)
    assert cameras.viewers() == 2

    status, body, headers = h.ask(f"/cameras/{GATE}/video.m3u8", token, Origin=WEB)
    assert (status, headers["Access-Control-Allow-Origin"], headers["Cache-Control"]) == (200, WEB, "no-store")
    for hidden in ("session", "audio", "rtsp", "127.0.0.1", USER):  # nothing about MediaMTX, sound or the camera
        assert hidden not in body.decode()
    sound = names[-1].replace("video1", "audio2")
    assert h.code(f"/cameras/{GATE}/{sound}", token)[0] == h.code(f"/cameras/{GATE}/audio2_stream.m3u8", token)[0] == 404

    time.sleep(1)
    later = h.play(GATE, token)
    assert later[-1] not in names and h.size(GATE, token, later) == (320, 240)  # it goes on
    wait_for(lambda: cameras.viewers() == 1, seconds=5, what="closed after the last viewer left")


def test_the_picture_keeps_its_shape(cameras: CameraServer, backend: FakeBackend, home: StartHome) -> None:
    """A phone held upright and one held sideways: video and picture for the zone editor."""
    h = home()
    for camera, stream, size in ((GATE, "upright", (144, 176)), (LAWN, "small", (176, 144))):
        backend.add(stream, cameras.connection(stream), camera_id=camera)
        token = backend.watch(camera)
        assert h.size(camera, token, h.play(camera, token)) == size
        status, body, headers = h.ask(f"/cameras/{camera}/picture.jpg", token)
        assert (status, headers["Content-Type"]) == (200, "image/jpeg")
        with av.open(io.BytesIO(body), mode="r", format="jpeg_pipe") as picture:
            [frame] = picture.decode(video=0)
            assert (frame.width, frame.height) == size


def test_a_phone_is_turned_while_somebody_watches(own_cameras: CameraServer, backend: FakeBackend, home: StartHome) -> None:
    """The browser takes the shape from the head of the video, so there must be a new one."""
    own_cameras.start("turning")
    backend.add("Phone", own_cameras.connection("turning"), camera_id=GATE)
    h = home(limits=replace(LIMITS, restart=1))
    token = backend.watch(GATE)

    def head() -> tuple[int, int]:
        name = h.play(GATE, token)[0]
        with av.open(io.BytesIO(h.ask(f"/cameras/{GATE}/{name}", token)[1]), mode="r") as video:
            size = video.streams.video[0].codec_context
            return size.width, size.height

    assert head() == (320, 240)
    feed = h.live._feeds[GATE]
    for _ in range(6):
        time.sleep(0.5)
        assert h.state(GATE, token) == "live" and h.live._feeds[GATE] is feed  # no restart without a reason
    own_cameras.turned.set()
    wait_for(lambda: h.live._feeds.get(GATE) is not feed or not h.state(GATE, token), what="noticed")
    assert head() == (240, 320)
    wait_for(lambda: h.live._feeds == {}, seconds=5)  # everybody left; turned again while nobody watches
    own_cameras.turned.clear()
    time.sleep(2)
    assert head() == (320, 240)


def test_renewed_token_goes_on_without_a_break(cameras: CameraServer, backend: FakeBackend, home: StartHome) -> None:
    backend.add("Gate", cameras.connection("small"), camera_id=GATE)
    h = home()
    old = backend.watch(GATE, seconds=10)
    ends = time.monotonic() + 11
    h.play(GATE, old)
    feed, seen = h.live._feeds[GATE], set()
    renewed = None
    while time.monotonic() < ends:
        if renewed is None and time.monotonic() > ends - 5:
            renewed = backend.watch(GATE)
        names = h.play(GATE, renewed or old)
        seen |= {int(n.rpartition("seg")[2].removesuffix(".mp4")) for n in names[1:]}
        time.sleep(0.2)
    assert h.live._feeds[GATE] is feed and len(h.live._viewers) == 1  # the same connection and the same viewer
    assert seen == set(range(min(seen), max(seen) + 1)) and len(seen) >= 6  # no piece is missing
    assert h.code(f"/cameras/{GATE}/video.m3u8", old) == (401, "STREAM_TOKEN_INVALID")  # the old one has expired


def test_a_token_opens_only_its_own_camera(cameras: CameraServer, backend: FakeBackend, home: StartHome) -> None:
    backend.add("Gate", cameras.connection("h264"), camera_id=GATE)
    backend.add("Lawn", cameras.connection("small"), camera_id=LAWN)
    h = home()
    gate, lawn = backend.watch(GATE), backend.watch(LAWN)
    gate_names, lawn_names = h.play(GATE, gate), h.play(LAWN, lawn)
    for what in ("session", "video.m3u8", "picture.jpg", lawn_names[0], lawn_names[-1]):
        assert h.ask(f"/cameras/{LAWN}/{what}", lawn)[0] == 200
        for token in (gate, None, "", TOKEN, "a" * 76, gate[:-1] + ("0" if gate[-1] != "0" else "1"), lawn + "x", lawn.upper()):
            assert h.code(f"/cameras/{LAWN}/{what}", token, X_Forwarded_For=str(uuid.uuid4())) == (
                401, "STREAM_TOKEN_INVALID"), (what, token)
        assert h.code(f"/cameras/{LAWN}/{what}", None, Authorization=f"Basic {lawn}")[0] == 401
    # A file of the other camera, with a token that is right for the address.
    assert h.code(f"/cameras/{GATE}/{lawn_names[-1]}", gate) == (404, "NOT_READY")
    inner = h.live._feeds[LAWN]._name  # MediaMTX's own name for the other camera
    for path in (
        f"/cameras/{GATE}/../{LAWN}/video.m3u8", f"/cameras/{GATE}/%2e%2e/{LAWN}/video.m3u8",
        f"/cameras/{GATE}/..%2f{LAWN}%2fvideo.m3u8", f"/cameras/{GATE}/%252e%252e%252f{LAWN}%252fvideo.m3u8",
        f"/cameras/{GATE}/..\\{LAWN}\\video.m3u8", f"/cameras/{GATE}/../{inner}/video1_stream.m3u8",
        f"/cameras/{GATE};/{LAWN}/video.m3u8", f"/cameras/{GATE}/video.m3u8?camera={LAWN}", f"/cameras/{GATE}/video.m3u8#x",
        f"/cameras/{GATE}%00/video.m3u8", f"/cameras/{GATE}/video.m3u8%0a", f"//cameras/{GATE}//video.m3u8",
        f"/cameras/{GATE}/{lawn_names[-1]}?x=1", f"/cameras/{GATE}/./video.m3u8", f"/cameras/{GATE}/video%2em3u8",
        f"http://127.0.0.1:{h.live._mediamtx.hls.rpartition(':')[2]}/{inner}/index.m3u8", f"/{inner}/index.m3u8",
        f"/cameras/{GATE}/index.m3u8", f"/cameras/{GATE}/", "/cameras", "/", "*", "/v3/config/paths/list",
        f"/cameras/{GATE.replace('1', '%EF%BC%91')}/session",  # a "1" of another alphabet
    ):
        status, body, _ = h.ask(path, gate)
        assert status == 404 and LAWN not in body.decode() and b"#EXTM3U" not in body, path
    for method in ("POST", "PUT", "DELETE", "HEAD", "PATCH", "CONNECT", "TRACE"):
        assert h.ask(f"/cameras/{GATE}/session", gate, method)[0] == 501
    assert h.ask(f"/cameras/{GATE}/session", gate, Content_Length="5")[0] == 400
    assert h.ask(f"/cameras/{GATE}/{gate_names[-1]}", gate)[0] in (200, 404)  # still alive after all this
    assert set(backend.stream_checks) == {gate, lawn}


def test_only_our_web_app(cameras: CameraServer, backend: FakeBackend, home: StartHome) -> None:
    backend.add("Gate", cameras.connection("small"), camera_id=GATE)
    h = home()
    token = backend.watch(GATE)
    names = h.play(GATE, token)
    for what in ("session", "video.m3u8", "picture.jpg", names[0]):
        for origin in ("https://evil.example", "null", WEB + ".evil.example", WEB.replace("https", "http"), WEB + ":444"):
            for method in ("GET", "OPTIONS"):
                status, _, headers = h.ask(f"/cameras/{GATE}/{what}", token, method, Origin=origin)
                assert status == 403 and "Access-Control-Allow-Origin" not in headers
    status, _, headers = h.ask(f"/cameras/{GATE}/session", None, "OPTIONS", Origin=WEB)  # the browser's question
    assert (status, headers["Access-Control-Allow-Origin"], headers["Access-Control-Allow-Headers"]) == (204, WEB, "Authorization")
    # The web app can also read why something was refused.
    status, _, headers = h.ask(f"/cameras/{GATE}/session", "wrong", Origin=WEB)
    assert status == 401 and headers["Access-Control-Allow-Origin"] == WEB


def test_wrong_tokens_cannot_flood_anybody(cameras: CameraServer, backend: FakeBackend, home: StartHome) -> None:
    backend.add("Gate", cameras.connection("small"), camera_id=GATE)
    h = home()
    token = backend.watch(GATE)
    h.play(GATE, token)
    checks = len(backend.stream_checks)
    path, guess = f"/cameras/{GATE}/session", "b" * 43 + "." + "c" * 32
    answers = [h.code(path, guess, X_Forwarded_For="203.0.113.9")[0] for _ in range(60)]
    assert answers == [401] * 20 + [429] * 40
    assert h.code(path, guess, X_Forwarded_For="203.0.113.10")[0] == 401  # another address
    block = [h.code(path, guess, X_Forwarded_For=f"2001:db8:1:2::{i:x}")[0] for i in range(25)]
    assert block == [401] * 20 + [429] * 5  # one IPv6 block counts as one visitor
    assert guess not in backend.stream_checks and len(backend.stream_checks) - checks < 20
    # Somebody with a real token at the same address is not locked out.
    assert h.ask(path, token, X_Forwarded_For="203.0.113.9")[0] == 200
    # A real token that has ended costs one question, however often it is sent.
    ended = backend.watch(GATE, seconds=0)
    assert {h.code(path, ended)[0] for _ in range(30)} == {401}
    assert backend.stream_checks.count(ended) == 1


def test_many_open_connections(cameras: CameraServer, backend: FakeBackend, home: StartHome) -> None:
    backend.add("Gate", cameras.connection("small"), camera_id=GATE)
    h = home()
    opened = [socket.create_connection(("127.0.0.1", h.live.gate.port), timeout=5) for _ in range(100)]
    opened[-1].settimeout(3)
    try:
        refused = opened[-1].recv(10)
    except ConnectionError:
        refused = b""
    assert refused == b""  # over the limit: closed at once
    for connection in opened:
        connection.close()
    token = backend.watch(GATE)
    wait_for(lambda: answers(h, token), what="works again")


def answers(h: Home, token: str) -> bool:
    try:
        return h.state(GATE, token) == "live"
    except (http.client.HTTPException, OSError):
        return False


@pytest.mark.parametrize("why", ["sign-out or deactivation", "privacy mode", "expired", "camera removed"])
def test_access_ends_soon(own_cameras: CameraServer, backend: FakeBackend, home: StartHome, why: str) -> None:
    own_cameras.start("small")
    gate = backend.add("Gate", own_cameras.connection("small"), camera_id=GATE)
    h = home()
    token = backend.watch(GATE, seconds=6 if why == "expired" else 300)
    names = h.play(GATE, token)
    paths = [f"/cameras/{GATE}/{what}" for what in ("session", "video.m3u8", names[-1], "picture.jpg")]
    assert all(h.ask(p, token)[0] == 200 for p in paths)
    expected, soon = (401, "STREAM_TOKEN_INVALID"), 1.5
    if why == "privacy mode":
        gate["privacy_mode"] = True
        expected = (403, "PRIVACY_MODE")
    elif why == "camera removed":
        backend.cameras, backend.stream_tokens = [], {}
    elif why == "expired":
        soon = 6
    else:
        backend.sign_out()
    wait_for(lambda: h.code(paths[0], token) == expected, seconds=soon)
    assert [h.code(p, token) for p in paths] == [expected] * 4
    # The gateway lets go of the camera. In privacy mode, and when it is removed, the service does too.
    left = 0 if why in ("privacy mode", "camera removed") else 1
    wait_for(lambda: own_cameras.viewers() == left, seconds=4, what="camera closed")
    if why == "privacy mode":
        gate["privacy_mode"] = False  # and it can be watched again
        assert h.play(GATE, backend.watch(GATE))


def test_backend_gone_while_somebody_watches(cameras: CameraServer, backend: FakeBackend, home: StartHome) -> None:
    backend.add("Gate", cameras.connection("small"), camera_id=GATE)
    h = home()
    token = backend.watch(GATE)
    h.play(GATE, token)
    backend.error = 503
    started = time.monotonic()
    wait_for(lambda: h.code(f"/cameras/{GATE}/session", token) == (503, "CHECK_FAILED"), seconds=5)
    assert time.monotonic() - started > 0.7  # a short failure does not stop the video
    assert h.code(f"/cameras/{GATE}/session", backend.watch(GATE)) == (503, "CHECK_FAILED")  # a token nobody checked yet
    backend.error = 0
    wait_for(lambda: h.state(GATE, token) == "live")


def test_limits(cameras: CameraServer, backend: FakeBackend, home: StartHome) -> None:
    for camera in (GATE, LAWN, OTHER):
        backend.add(camera, cameras.connection("small"), camera_id=camera)
    h = home(limits=Limits(cameras=2, viewers=2, viewer_gone=5, rules=RULES, pace=PACE))
    a_gate, a_lawn, a_other = (backend.watch(c, "a") for c in (GATE, LAWN, OTHER))
    b_gate, c_gate = backend.watch(GATE, "b"), backend.watch(GATE, "c")
    for camera, token in ((GATE, a_gate), (LAWN, a_lawn), (GATE, b_gate)):
        h.play(camera, token)
    def still_there() -> None:
        assert [h.state(GATE, a_gate), h.state(LAWN, a_lawn), h.state(GATE, b_gate)] == ["live"] * 3
    still_there()
    assert h.code(f"/cameras/{OTHER}/session", a_other) == (503, "TOO_MANY_CAMERAS")
    assert h.code(f"/cameras/{GATE}/session", c_gate) == (503, "TOO_MANY_VIEWERS")
    assert h.code(f"/cameras/{GATE}/video.m3u8", c_gate) == (503, "TOO_MANY_VIEWERS")
    assert h.ask(f"/cameras/{GATE}/picture.jpg", c_gate)[0] == 200  # a single picture is not a stream
    still_there()
    wait_for(lambda: h.state(GATE, c_gate) == "live", what="a place after a and b left")
    assert Limits().cameras == 4 and Limits().viewers == 3


def in_state(h: Home, camera: str, token: str, state: str) -> bool:
    return h.state(camera, token) == state


def test_cameras_without_video(cameras: CameraServer, backend: FakeBackend, home: StartHome) -> None:
    dead = Connection(f"rtsp://127.0.0.1:{free_port()}/x", USER, PASSWORD)
    expected = {"offline": dead, "error": cameras.connection("h265"), "error ": cameras.connection(password="nope")}
    ids = {name: str(uuid.uuid4()) for name in expected}
    for name, connection in expected.items():
        backend.add(name, connection, camera_id=ids[name])
    h = home()
    for name, camera in ids.items():
        token = backend.watch(camera)
        wait_for(functools.partial(in_state, h, camera, token, name.strip()), what=name)
        assert h.code(f"/cameras/{camera}/picture.jpg", token) == (503, "NO_PICTURE")
    assert h.live._feeds == {}  # not even tried


def test_camera_drops_while_somebody_watches(own_cameras: CameraServer, backend: FakeBackend, home: StartHome) -> None:
    own_cameras.start("small")
    backend.add("Gate", own_cameras.connection("small"), camera_id=GATE)
    h = home()
    token = backend.watch(GATE)
    h.play(GATE, token)
    own_cameras.stop()
    wait_for(lambda: h.state(GATE, token) == "offline")
    own_cameras.start("small")
    names = h.play(GATE, token)
    wait_for(lambda: h.size(GATE, token, h.play(GATE, token)) == (176, 144), what=f"video again after {names[0]}")


def test_mediamtx_crashes(cameras: CameraServer, backend: FakeBackend, home: StartHome) -> None:
    backend.add("Gate", cameras.connection("small"), camera_id=GATE)
    h = home()
    token = backend.watch(GATE)
    h.play(GATE, token)
    process = h.live._mediamtx._process
    assert process is not None
    process.kill()
    wait_for(lambda: h.live._mediamtx._process not in (None, process) and h.state(GATE, token) == "live")


@pytest.mark.parametrize(("state", "allowed", "missing"), [
    ("Stopped", ("https", "funnel"), ts.SWITCHED_OFF), ("NeedsLogin", (), ts.NOT_SIGNED_IN), ("Starting", (), ts.NOT_RUNNING),
    ("Running", (), ts.NO_HTTPS), ("Running", ("https",), ts.NO_FUNNEL)])
def test_tailscale_is_not_ready(cameras: CameraServer, backend: FakeBackend, home: StartHome, tailscale: FakeTailscale,
                                state: str, allowed: tuple[str, ...], missing: str) -> None:
    backend.add("Gate", cameras.connection("small"), camera_id=GATE)
    tailscale.set(state, allowed)
    h = home()
    wait_for(lambda: h.service.summary()["live_video"] == missing)
    wait_for(lambda: backend.health(GATE) == "ok")  # everything from part 1 goes on
    backend.add_job("j", GATE, cameras.connection("small"))
    wait_for(lambda: backend.result("j") == {"health": "ok"})
    assert all("viewing_url" not in r for r in backend.reports) and tailscale.public() is None
    tailscale.set()  # the user does what the message says; no restart is needed
    wait_for(lambda: backend.reports[-1].get("viewing_url") == ADDRESS)
    tailscale.set(state, allowed)
    wait_for(lambda: "viewing_url" not in backend.reports[-1] and tailscale.public() is None)


def test_without_tailscale_or_funnel_in_use(cameras: CameraServer, backend: FakeBackend, home: StartHome, tailscale: FakeTailscale) -> None:
    backend.add("Gate", cameras.connection("small"), camera_id=GATE)
    h = home(command=None)
    wait_for(lambda: backend.health(GATE) == "ok" and h.service.summary()["live_video"] == ts.NOT_INSTALLED)
    assert h.service.stop()
    tailscale.set(busy=True)
    h = home()
    wait_for(lambda: h.service.summary()["live_video"] == ts.FUNNEL_FAILED)
    assert all("viewing_url" not in r for r in backend.reports)


def test_mediamtx_is_missing_or_broken(cameras: CameraServer, backend: FakeBackend, home: StartHome, tmp_path: Path,
                                       monkeypatch: pytest.MonkeyPatch) -> None:
    backend.add("Gate", cameras.connection("small"), camera_id=GATE)
    h = home(program=tmp_path / "missing.exe")
    wait_for(lambda: backend.health(GATE) == "ok" and h.service.summary()["live_video"] == NO_MEDIAMTX)
    assert h.service.stop()
    monkeypatch.setattr(mediamtx_module, "START_TIMEOUT", 0.5)
    broken = tmp_path / "broken.exe"
    broken.write_text("not a program")
    h = home(program=broken)
    wait_for(lambda: h.service.summary()["live_video"] == MEDIAMTX_FAILED)
    assert all("viewing_url" not in r for r in backend.reports)


@pytest.mark.parametrize("strict", [False, True])
def test_backend_without_live_video(cameras: CameraServer, home: StartHome, tailscale: FakeTailscale, strict: bool) -> None:
    """The API that is live before the merge. It may refuse or ignore what it does not know."""
    old = FakeBackend(strict=strict, knows_video=False)
    old.start()
    try:
        old.add("Gate", cameras.connection("small"), camera_id=GATE)
        h = home(backend=old)
        wait_for(lambda: old.health(GATE) == "ok" and h.service.summary()["live_video"] == OLD_BACKEND)
        time.sleep(0.5)
        assert tailscale.public() is None  # nothing is open that nobody can use
        assert h.code(f"/cameras/{GATE}/session", old.watch(GATE))[0] in (403, 404, 503)
        old.knows_video = True  # the deploy
        wait_for(lambda: old.reports[-1].get("viewing_url") == ADDRESS)
    finally:
        h.service.stop()
        old.stop()


def test_stop_closes_everything(own_cameras: CameraServer, backend: FakeBackend, home: StartHome, tailscale: FakeTailscale,
                                tmp_path: Path) -> None:
    own_cameras.start("small")
    backend.add("Gate", own_cameras.connection("small"), camera_id=GATE)
    h = home()
    wait_for(lambda: backend.reports and backend.reports[-1].get("viewing_url"))
    h.play(GATE, backend.watch(GATE))
    config = str(tmp_path / "mediamtx.json")
    assert len(programs(config)) == 1
    text = (tmp_path / "mediamtx.json").read_text()
    assert PASSWORD not in text and "rtsp:/" not in text and str(own_cameras.port) not in text
    assert h.service.stop()
    assert tailscale.public() is None and programs(config) == {}
    with pytest.raises(OSError):
        socket.create_connection(("127.0.0.1", h.live.gate.port), timeout=1).close()
    wait_for(lambda: own_cameras.viewers() == 0, seconds=2)
    assert not (tmp_path / "mediamtx.json").exists()
