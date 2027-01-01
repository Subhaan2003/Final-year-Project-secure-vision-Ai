"""The gate: the only thing that can be reached from the internet. It checks every single request.

    GET /cameras/<id>/session       the state of the live video; also opens the camera
    GET /cameras/<id>/video.m3u8    the list of video files
    GET /cameras/<id>/<file>.mp4    one piece of video, if it was in that list
    GET /cameras/<id>/picture.jpg   one picture, for the zone editor
    GET /hello                      shows that this address leads to this computer

The address must match exactly: no encoded characters, no "..", no query. The token is in the Authorization
header, never in the address. Nothing is logged about requests.
"""

import contextlib
import json
import logging
import re
import socket
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import TYPE_CHECKING, Any

from securevision_onprem.access import WrongTokens

if TYPE_CHECKING:
    from securevision_onprem.live import LiveVideo

log = logging.getLogger(__name__)

_ROUTE = re.compile(r"/cameras/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/"
                    r"(session|video\.m3u8|picture\.jpg|[A-Za-z0-9]+_video[0-9]+_[a-z0-9]+\.mp4)")
_TYPES = {"m3u8": "application/vnd.apple.mpegurl", "mp4": "video/mp4", "jpg": "image/jpeg"}
MAX_CONNECTIONS = 64
IDLE_SECONDS = 20


class Refusal(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(code)
        self.status, self.code, self.message = status, code, message


NOT_FOUND = Refusal(404, "NOT_FOUND", "Nothing here.")


class _Server(ThreadingHTTPServer):
    daemon_threads = True
    block_on_close = False

    def __init__(self, handler: type[BaseHTTPRequestHandler]) -> None:
        super().__init__(("127.0.0.1", 0), handler)
        self._free = threading.BoundedSemaphore(MAX_CONNECTIONS)
        self._open: set[socket.socket] = set()

    def process_request(self, request: Any, client_address: Any) -> None:
        if not self._free.acquire(blocking=False):
            self.shutdown_request(request)  # too many at once
            return
        self._open.add(request)
        super().process_request(request, client_address)

    def process_request_thread(self, request: Any, client_address: Any) -> None:
        try:
            super().process_request_thread(request, client_address)
        finally:
            self._open.discard(request)
            self._free.release()

    def handle_error(self, request: Any, client_address: Any) -> None:
        kind = sys.exc_info()[0]
        if kind and not issubclass(kind, OSError):  # OSError: the other side went away
            log.error("Unexpected problem in the gate (%s).", kind.__name__)

    def close_all(self) -> None:
        for connection in list(self._open):
            with contextlib.suppress(OSError):
                connection.shutdown(socket.SHUT_RDWR)


class Gate:
    def __init__(self, live: "LiveVideo", hello: str, wrong_tokens: WrongTokens) -> None:
        self.hello = f"secure-vision {hello}"
        gate = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"
            timeout = IDLE_SECONDS

            def version_string(self) -> str:
                return "gate"

            def log_message(self, *args: Any) -> None:
                pass  # requests are never logged

            def send_error(self, code: int, message: str | None = None, explain: str | None = None) -> None:
                self.close_connection = True  # a request that is not proper HTTP, or another method
                self._send(code, b"", "text/plain")

            def _send(self, status: int, body: bytes, kind: str, **headers: str) -> None:
                self.send_response(status)
                origin = self._origin() if getattr(self, "headers", None) else None
                if origin and origin == live.web_origin:
                    self.send_header("Access-Control-Allow-Origin", origin)
                for name, value in headers.items():
                    self.send_header(name.replace("_", "-"), value)
                self.send_header("Vary", "Origin")
                self.send_header("Cache-Control", "no-store")
                self.send_header("X-Content-Type-Options", "nosniff")
                self.send_header("Referrer-Policy", "no-referrer")
                self.send_header("Content-Security-Policy", "default-src 'none'")
                self.send_header("Content-Type", kind)
                self.send_header("Content-Length", str(len(body)))
                if self.close_connection:
                    self.send_header("Connection", "close")
                self.end_headers()
                self.wfile.write(body)

            def _origin(self) -> str | None:
                return self.headers.get("Origin")

            def _refuse(self, refusal: Refusal) -> None:
                body = json.dumps({"error": {"code": refusal.code, "message": refusal.message}}).encode()
                self._send(refusal.status, body, "application/json")

            def _route(self) -> tuple[str, str]:
                if self.headers.get("Content-Length", "0") != "0" or self.headers.get("Transfer-Encoding"):
                    self.close_connection = True  # nothing here takes a body
                    raise Refusal(400, "BAD_REQUEST", "Send no body.")
                match = _ROUTE.fullmatch(self.path)
                if match is None:
                    raise NOT_FOUND
                if self._origin() not in (None, live.web_origin):
                    raise Refusal(403, "WRONG_ORIGIN", "Only the Secure Vision AI web app can use this address.")
                return match[1], match[2]

            def do_OPTIONS(self) -> None:
                """The browser asks whether the web app may send the token. Needs no token."""
                try:
                    self._route()
                except Refusal as refusal:
                    return self._refuse(refusal)
                self._send(204, b"", "text/plain", Access_Control_Allow_Methods="GET",
                           Access_Control_Allow_Headers="Authorization", Access_Control_Max_Age="7200")

            def do_GET(self) -> None:
                if self.path == "/hello":
                    return self._send(200, gate.hello.encode(), "text/plain")
                try:
                    camera_id, what = self._route()
                    viewer = live.who(self._token(camera_id), camera_id)
                    if what == "session":
                        state = live.session(camera_id, viewer)
                        return self._send(200, json.dumps({"state": state}).encode(), "application/json")
                    body = live.picture(camera_id) if what == "picture.jpg" else live.file(camera_id, viewer, what)
                except Refusal as refusal:
                    return self._refuse(refusal)
                self._send(200, body, _TYPES[what.rpartition(".")[2]])

            def _token(self, camera_id: str) -> str:
                kind, _, token = (self.headers.get("Authorization") or "").partition(" ")
                if kind == "Bearer" and live.is_signed(token, camera_id):
                    return token
                # Set by Tailscale, which replaces whatever the visitor sent.
                address = self.headers.get("X-Forwarded-For") or self.client_address[0]
                self.close_connection = True
                if wrong_tokens.too_many(address[:64]):
                    raise Refusal(429, "TOO_MANY_ATTEMPTS", "Too many wrong tokens. Wait a minute.")
                raise Refusal(401, "STREAM_TOKEN_INVALID", "This live-view link is not valid or has expired.")

        self._server = _Server(Handler)
        self.port = int(self._server.server_address[1])
        self._started = False

    def start(self) -> None:
        self._started = True
        threading.Thread(target=self._server.serve_forever, args=(0.1,), name="gate", daemon=True).start()

    def stop(self) -> None:
        if self._started:
            self._server.shutdown()
        self._server.server_close()
        self._server.close_all()
