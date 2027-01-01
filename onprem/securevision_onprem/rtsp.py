"""Asks a camera: do you answer, do you accept this password, and do you send H.264?

The video library cannot tell a wrong password from other problems, and its error texts contain the
password. So this small RTSP client asks first (DESCRIBE) and reads the camera's own answer.
"""

import base64
import hashlib
import re
import secrets
import socket
import ssl
import time
from urllib.parse import urlsplit, urlunsplit

from securevision_onprem.models import OK, Connection, Finding

ANSWER_TIMEOUT = 5.0  # for each answer
TOTAL_TIMEOUT = 12.0
MAX_ANSWER = 256 * 1024

CODEC_NAMES = {"H265": "H.265", "HEVC": "H.265", "JPEG": "MJPEG", "MP4V-ES": "MPEG-4", "AV1": "AV1", "VP8": "VP8",
               "VP9": "VP9"}
STATIC_TYPES = {"26": "JPEG", "31": "H261", "32": "MPEG-2"}  # payload numbers that need no rtpmap line


def _silent(detail: str) -> Finding:
    return Finding("no_response", detail)


NO_ANSWER = _silent("The camera does not answer. Check that it is on and in the same network.")
NOT_RTSP = _silent("Something answers at this address, but it is not a camera stream. Check the port.")
WRONG_LOGIN = Finding("auth_failed", "The camera rejected the username or password.")


class _Broken(Exception):
    """The connection failed or the answer makes no sense."""


class _Answer:
    def __init__(self, status: int, headers: list[tuple[str, str]], body: str) -> None:
        self.status, self.headers, self.body = status, headers, body

    def all(self, name: str) -> list[str]:
        return [v for k, v in self.headers if k == name]


class _Client:
    def __init__(self, url: str, deadline: float) -> None:
        parts = urlsplit(url)
        self.secure = parts.scheme.lower() == "rtsps"
        self.host = parts.hostname or ""
        self.port = parts.port or (322 if self.secure else 554)
        # The address as the camera sees it: never with a login in it.
        self.url = urlunsplit((parts.scheme.lower(), parts.netloc.rpartition("@")[2], parts.path, parts.query, ""))
        self.deadline = deadline
        self.sequence = 0
        self.sock: socket.socket | None = None
        self.buffer = b""

    def _time_left(self) -> float:
        left = min(ANSWER_TIMEOUT, self.deadline - time.monotonic())
        if left <= 0:
            raise TimeoutError
        return left

    def connect(self) -> None:
        self.close()
        sock = socket.create_connection((self.host, self.port), timeout=self._time_left())
        if self.secure:
            # Cameras make their own certificates, so there is nothing to check them against.
            context = ssl.create_default_context()
            context.check_hostname = False
            context.verify_mode = ssl.CERT_NONE
            sock = context.wrap_socket(sock, server_hostname=self.host)
        self.sock, self.buffer = sock, b""

    def close(self) -> None:
        if self.sock is not None:
            self.sock.close()
            self.sock = None

    def _receive(self) -> None:
        assert self.sock is not None  # noqa: S101
        self.sock.settimeout(self._time_left())
        data = self.sock.recv(65536)
        if not data:
            raise ConnectionResetError
        self.buffer += data
        if len(self.buffer) > MAX_ANSWER:
            raise _Broken

    def describe(self, authorization: str | None) -> _Answer:
        if self.sock is None:
            self.connect()
        assert self.sock is not None  # noqa: S101
        self.sequence += 1
        lines = [f"DESCRIBE {self.url} RTSP/1.0", f"CSeq: {self.sequence}", "Accept: application/sdp",
                 "User-Agent: SecureVision"]
        if authorization:
            lines.append(f"Authorization: {authorization}")
        self.sock.sendall(("\r\n".join(lines) + "\r\n\r\n").encode())
        while b"\r\n\r\n" not in self.buffer:
            if self.buffer and not b"RTSP/".startswith(self.buffer[:5]) and not self.buffer.startswith(b"RTSP/"):
                raise _Broken
            self._receive()
        head, _, self.buffer = self.buffer.partition(b"\r\n\r\n")
        first, *rest = head.decode("utf-8", "replace").split("\r\n")
        match = re.match(r"RTSP/\d\.\d (\d{3})", first)
        if match is None:
            raise _Broken
        headers = [(k.strip().lower(), v.strip()) for k, _, v in (line.partition(":") for line in rest)]
        length = next((int(v) for k, v in headers if k == "content-length" and v.isdigit()), 0)
        if length > MAX_ANSWER:
            raise _Broken
        while len(self.buffer) < length:
            self._receive()
        body, self.buffer = self.buffer[:length], self.buffer[length:]
        return _Answer(int(match[1]), headers, body.decode("utf-8", "replace"))


def _authorization(challenges: list[str], connection: Connection, url: str) -> str | None:
    """The answer to the camera's login question, or None when it asks for an unknown kind of login."""
    for challenge in challenges:
        kind, _, rest = challenge.partition(" ")
        if kind.lower() != "digest":
            continue
        values = {k.lower(): quoted or plain for k, quoted, plain in re.findall(r'(\w+)=(?:"([^"]*)"|([^\s,]+))', rest)}
        algorithm = values.get("algorithm", "MD5")
        if algorithm.upper() not in ("MD5", "SHA-256"):
            continue

        def digest(text: str, name: str = algorithm.upper()) -> str:
            # MD5 is what the RTSP standard prescribes here.
            return (hashlib.sha256(text.encode()) if name == "SHA-256"
                    else hashlib.md5(text.encode(), usedforsecurity=False)).hexdigest()

        realm, nonce = values.get("realm", ""), values.get("nonce", "")
        user = digest(f"{connection.username}:{realm}:{connection.password}")
        request = digest(f"DESCRIBE:{url}")
        answer = [f'username="{connection.username}"', f'realm="{realm}"', f'nonce="{nonce}"', f'uri="{url}"']
        if "auth" in re.split(r"[\s,]+", values.get("qop", "")):
            own = secrets.token_hex(8)
            answer += [f'response="{digest(f"{user}:{nonce}:00000001:{own}:auth:{request}")}"', "qop=auth",
                       "nc=00000001", f'cnonce="{own}"']
        else:
            answer.append(f'response="{digest(f"{user}:{nonce}:{request}")}"')
        if "algorithm" in values:
            answer.append(f"algorithm={algorithm}")
        if "opaque" in values:
            answer.append(f'opaque="{values["opaque"]}"')
        return "Digest " + ", ".join(answer)
    if any(c.lower().startswith("basic") for c in challenges):
        return "Basic " + base64.b64encode(f"{connection.username}:{connection.password}".encode()).decode()
    return None


def video_codecs(sdp: str) -> list[str]:
    """The video formats the camera offers, e.g. ["H264"]."""
    codecs: list[str] = []
    wanted = ""  # payload number of the video part we are in
    for line in sdp.splitlines():
        line = line.strip()
        if line.startswith("m="):
            words = line[2:].split()
            wanted = words[3] if words[:1] == ["video"] and len(words) > 3 else ""
            if wanted:
                codecs.append(STATIC_TYPES.get(wanted, ""))
        elif wanted and line.startswith(f"a=rtpmap:{wanted} "):
            codecs[-1] = line.split(" ", 1)[1].split("/")[0].strip().upper()
    return codecs


def codec_label(codec: str) -> str:
    """A short name the backend accepts, whatever the camera sent."""
    return CODEC_NAMES.get(codec) or re.sub(r"[^A-Z0-9.+-]", "", codec)[:20].lstrip(".+-") or "another format"


def _judge(answer: _Answer) -> Finding:
    if answer.status in (401, 403):
        return WRONG_LOGIN
    if answer.status == 404:
        return _silent("The camera answers, but has no video at this address. Check the part after the port.")
    if answer.status in (453, 503):
        return _silent("The camera is busy: it does not allow another viewer.")
    if answer.status != 200:
        return _silent(f"The camera answers with error {answer.status}.")
    codecs = video_codecs(answer.body)
    if not codecs:
        return _silent("The camera answers, but sends no video.")
    if "H264" in codecs:
        return OK
    label = codec_label(codecs[0])
    return Finding("no_response", f"The camera sends {label}. Change its video format to H.264.", label)


def ask_camera(connection: Connection) -> Finding:
    """Takes at most about 12 seconds. Does not start the video."""
    client = _Client(connection.url, time.monotonic() + TOTAL_TIMEOUT)
    try:
        answer = client.describe(None)
        for _ in range(2):  # the second round is only for a camera that says our nonce was too old
            if answer.status != 401:
                break
            challenges = answer.all("www-authenticate")
            authorization = _authorization(challenges, connection, client.url)
            if authorization is None:
                return Finding("auth_failed", "The camera asks for a kind of login that is not supported.")
            try:
                answer = client.describe(authorization)
            except (ConnectionError, BrokenPipeError):  # some cameras hang up after every 401
                client.connect()
                answer = client.describe(authorization)
            if not any("stale=true" in c.lower().replace('"', "") for c in answer.all("www-authenticate")):
                break
        return _judge(answer)
    except _Broken:
        return NOT_RTSP
    except (OSError, ValueError):  # also: no such host, timeout, TLS problems
        return NO_ANSWER
    finally:
        client.close()
