"""What the service finds out about a camera, with a real local RTSP server."""

import socket
import threading
import time
from collections.abc import Callable, Iterator
from pathlib import Path

import pytest

from securevision_onprem import rtsp
from securevision_onprem.camera import full_check
from securevision_onprem.models import OK, Connection
from securevision_onprem.rtsp import ask_camera, codec_label, video_codecs
from tests.conftest import ODD_PASSWORD, PASSWORD, USER, CameraServer, free_port


def test_good_camera(cameras: CameraServer) -> None:
    for path in ("h264", "small"):  # another size and frame rate; no sound
        assert ask_camera(cameras.connection(path)) is OK
        assert full_check(cameras.connection(path)) is OK


def test_basic_login_and_odd_password(tmp_path: Path) -> None:
    server = CameraServer(tmp_path, basic=True)
    server.start("small")
    try:
        assert full_check(server.connection("small", ODD_PASSWORD)) is OK
        assert ask_camera(server.connection("small", "wrong")).health == "auth_failed"
    finally:
        server.stop()


def test_wrong_password_is_not_no_response(cameras: CameraServer) -> None:
    for connection in (cameras.connection(password="wrong"), Connection(cameras.connection().url, "someone", PASSWORD)):
        finding = full_check(connection)
        assert finding.health == "auth_failed" and "password" in finding.detail


def test_camera_is_off() -> None:
    finding = full_check(Connection(f"rtsp://127.0.0.1:{free_port()}/h264", USER, PASSWORD))
    assert finding.health == "no_response" and "does not answer" in finding.detail
    assert ask_camera(Connection("rtsp://no-such-camera.invalid/x", USER, PASSWORD)).health == "no_response"


def test_wrong_path(cameras: CameraServer) -> None:
    finding = full_check(cameras.connection("nothing-here"))
    assert finding.health == "no_response" and "no video at this address" in finding.detail


def test_h265(cameras: CameraServer) -> None:
    finding = full_check(cameras.connection("h265"))
    assert (finding.health, finding.unsupported_codec) == ("no_response", "H.265")
    assert finding.detail == "The camera sends H.265. Change its video format to H.264."


@pytest.fixture
def odd_camera() -> Iterator[Callable[..., Connection]]:
    """A camera that gives these answers, one per request. It hangs up after an answer that ends with b"!"."""
    servers = []

    def start(*answers: bytes) -> Connection:
        server = socket.create_server(("127.0.0.1", 0))
        servers.append(server)

        def serve() -> None:
            left = list(answers)
            while left:
                try:
                    client, _ = server.accept()
                except OSError:
                    return
                with client:
                    while left and client.recv(65536):
                        answer = left.pop(0)
                        client.sendall(answer.removesuffix(b"!"))
                        if answer.endswith(b"!"):
                            break
                    if not left:
                        time.sleep(0.5)

        threading.Thread(target=serve, daemon=True).start()
        return Connection(f"rtsp://127.0.0.1:{server.getsockname()[1]}/x", USER, PASSWORD)

    yield start
    for server in servers:
        server.close()


SDP = b"v=0\r\nm=video 0 RTP/AVP 96\r\na=rtpmap:96 H264/90000\r\n"
GOOD = b"RTSP/1.0 200 OK\r\nCSeq: 2\r\nContent-Length: %d\r\n\r\n%s" % (len(SDP), SDP)
LOGIN = b'RTSP/1.0 401 Unauthorized\r\nWWW-Authenticate: Digest realm="a, b", nonce="n"%s\r\n\r\n'


def test_odd_cameras(odd_camera: Callable[..., Connection], monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(rtsp, "ANSWER_TIMEOUT", 0.5)
    # Hangs up after every 401; says that our login question was too old.
    assert ask_camera(odd_camera(LOGIN % b"" + b"!", GOOD)) is OK
    assert ask_camera(odd_camera(LOGIN % b"", LOGIN % b", stale=TRUE", GOOD)) is OK
    assert ask_camera(odd_camera(LOGIN % b', qop="auth", algorithm=SHA-256', GOOD)) is OK
    assert ask_camera(odd_camera(LOGIN % b"", LOGIN % b"")).health == "auth_failed"
    assert ask_camera(odd_camera(b"RTSP/1.0 401 No\r\nWWW-Authenticate: Kerberos\r\n\r\n")).health == "auth_failed"
    # Not a camera, no end, far too long, silent.
    assert "not a camera stream" in ask_camera(odd_camera(b"HTTP/1.1 400 Bad Request\r\n\r\n")).detail
    assert ask_camera(odd_camera(b"RTSP/1.0 200 OK\r\nContent-Length: 999999999\r\n\r\n")).health == "no_response"
    assert ask_camera(odd_camera(b"RTSP/1.0 200 OK\r\nContent-Length: 50\r\n\r\nv=0")).health == "no_response"
    assert "busy" in ask_camera(odd_camera(b"RTSP/1.0 453 Not Enough Bandwidth\r\n\r\n")).detail
    assert "no video" in ask_camera(odd_camera(b"RTSP/1.0 200 OK\r\n\r\n")).detail
    started = time.monotonic()
    assert "does not answer" in ask_camera(odd_camera(b"")).detail
    assert time.monotonic() - started < 2


def test_reads_the_video_format() -> None:
    assert video_codecs("m=audio 0 RTP/AVP 97\na=rtpmap:97 H264/1\nm=video 0 RTP/AVP 98\na=rtpmap:98 h265/90000") == ["H265"]
    assert video_codecs("m=video 0 RTP/AVP 26") == ["JPEG"]
    assert [codec_label(c) for c in ("H265", "JPEG", "MP4V-ES", "", "<B>X</B>", "..")] == [
        "H.265", "MJPEG", "MPEG-4", "another format", "BXB", "another format"]


def test_login_is_never_shown_by_accident() -> None:
    connection = Connection("rtsp://10.0.0.7/x?k=v", USER, "p@ss:w/rd#1%?&")
    assert repr(connection) == str(connection) == "Connection(hidden)"
    assert connection.url_with_login() == "rtsp://viewer:p%40ss%3Aw%2Frd%231%25%3F%26@10.0.0.7/x?k=v"
