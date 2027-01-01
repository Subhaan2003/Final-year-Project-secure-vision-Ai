"""Live video: brings MediaMTX, the gate and the public address together, and decides which cameras are open.

    browser ──https──► Tailscale Funnel ──► gate (checks every request) ──► MediaMTX ──RTSP──► camera

Only the public address can be reached from outside. The gate and MediaMTX listen on this computer only.
"""

import logging
import secrets
import threading
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol

from securevision_onprem.access import Denied, Rules, TokenCheck, WrongTokens
from securevision_onprem.api import BackendApi
from securevision_onprem.gate import Gate, Refusal
from securevision_onprem.mediamtx import Feed, MediaMTX, NotReady
from securevision_onprem.models import Connection, Finding
from securevision_onprem.tailscale import Pace, PublicAddress

log = logging.getLogger(__name__)

NO_MEDIAMTX = "MediaMTX is missing. Run setup.cmd again."
MEDIAMTX_FAILED = "MediaMTX does not start. Run setup.cmd again."
OLD_BACKEND = "The backend does not support live video yet."


@dataclass(frozen=True)
class Limits:
    # Upload speed needed: cameras x viewers x bitrate of one camera.
    cameras: int = 4
    viewers: int = 3
    # Seconds without a request after which a viewer is gone. The camera is closed with its last viewer.
    viewer_gone: float = 12
    # Live video starts again when the picture changes its shape, but not more often than this.
    restart: float = 5
    rules: Rules = field(default_factory=Rules)
    pace: Pace = field(default_factory=Pace)


class CameraView(Protocol):
    """What live video needs to know about a camera. The service has it."""

    @property
    def connection(self) -> Connection: ...

    @property
    def finding(self) -> Finding | None: ...

    @property
    def picture_format(self) -> bytes | None: ...

    def picture(self) -> bytes | None: ...


class LiveVideo:
    def __init__(self, api: BackendApi, machine_token: str, folder: Path, program: Path,
                 tailscale: Sequence[str] | None, limits: Limits | None = None) -> None:
        self._api = api
        self._limits = limits or Limits()
        self._program = program
        self._mediamtx = MediaMTX(program, folder)
        self._ready = False
        self._problem: str | None = "Starting…"
        self._cameras: Mapping[str, CameraView] = {}
        self._on_change: Callable[[], None] = lambda: None
        self._on_privacy: Callable[[], None] = lambda: None
        self._feeds: dict[str, Feed] = {}
        self._viewers: dict[tuple[str, str], float] = {}  # (camera, viewer): last request
        self._lock = threading.RLock()
        self._stop = threading.Event()
        self._tokens = TokenCheck(api, machine_token, self._limits.rules)
        self.gate = Gate(self, secrets.token_hex(8), WrongTokens(self._limits.rules))
        self._public = PublicAddress(self.gate.port, self.gate.hello, self._changed, tailscale, self._limits.pace)
        self._public_started = False
        self._thread = threading.Thread(target=self._run, name="live video", daemon=True)

    # --- used by the service ---------------------------------------------------------------------

    def start(self, on_change: Callable[[], None], on_privacy: Callable[[], None]) -> None:
        self._on_change, self._on_privacy = on_change, on_privacy
        self.gate.start()
        self._thread.start()

    def stop(self) -> None:
        """Closes the public address first, then the gate, the cameras and MediaMTX."""
        self._stop.set()
        if self._public_started:
            self._public.stop()
        self.gate.stop()
        self._thread.join(15)

    def update(self, cameras: Mapping[str, CameraView]) -> None:
        """All cameras that may be contacted. Others (removed, privacy mode) are closed at once."""
        with self._lock:
            self._cameras = dict(cameras)
            for camera_id, feed in list(self._feeds.items()):
                camera = self._cameras.get(camera_id)
                if camera is None or camera.connection != feed.connection:
                    self._close(camera_id)

    @property
    def address(self) -> str | None:
        """Where browsers find the video, or None if they cannot get any now."""
        return self._public.address if self._ready else None

    @property
    def problem(self) -> str | None:
        """What is missing for live video, in words, or None."""
        return self._problem or self._public.problem

    # --- in the background -----------------------------------------------------------------------

    def _changed(self) -> None:
        if not self._stop.is_set():
            self._on_change()

    def _set(self, ready: bool, problem: str | None) -> None:
        if (ready, problem) != (self._ready, self._problem):
            self._ready, self._problem = ready, problem
            if problem:
                log.warning("No live video: %s", problem)
            self._changed()

    def _run(self) -> None:
        wait = 1.0
        while not self._stop.wait(0.0):
            if self._api.web_origin is None:
                if self._api.answered:
                    self._set(False, OLD_BACKEND)
                self._stop.wait(0.5)
            elif not self._program.exists():
                self._set(False, NO_MEDIAMTX)
                self._stop.wait(5)
            elif not self._mediamtx.running():
                self._drop_all()
                try:
                    started = self._mediamtx.start()
                except OSError:
                    started = False
                if started:
                    wait = 1.0
                    self._set(True, None)
                    if not self._public_started:
                        self._public_started = True
                        self._public.start()
                else:
                    self._set(False, MEDIAMTX_FAILED)
                    self._stop.wait(wait)
                    wait = min(wait * 2, 30)
            else:
                self._close_unwatched()
                self._follow_turned_pictures()
                self._stop.wait(0.5)
        self._drop_all()
        self._mediamtx.stop()

    def _close_unwatched(self) -> None:
        with self._lock:
            now = time.monotonic()
            self._viewers = {k: t for k, t in self._viewers.items() if now - t < self._limits.viewer_gone}
            watched = {camera_id for camera_id, _ in self._viewers}
            for camera_id in list(self._feeds):
                if camera_id not in watched:
                    self._close(camera_id)

    def _follow_turned_pictures(self) -> None:
        """MediaMTX tells browsers the size of the picture only once, so a turned picture would be stretched."""
        with self._lock:
            for camera_id, feed in self._feeds.items():
                camera = self._cameras.get(camera_id)
                if camera is None or camera.picture_format in (None, feed.picture_format):
                    continue
                if feed.picture_format is None:
                    feed.picture_format = camera.picture_format
                elif time.monotonic() - feed.started > self._limits.restart:
                    feed.close()
                    self._feeds[camera_id] = self._open(camera)

    def _open(self, camera: CameraView) -> Feed:
        return Feed(self._mediamtx, camera.connection, camera.picture_format)

    def _close(self, camera_id: str) -> None:
        self._viewers = {k: t for k, t in self._viewers.items() if k[0] != camera_id}
        feed = self._feeds.pop(camera_id, None)
        if feed:
            feed.close()

    def _drop_all(self) -> None:
        with self._lock:
            for camera_id in list(self._feeds):
                self._close(camera_id)

    # --- used by the gate ------------------------------------------------------------------------

    @property
    def web_origin(self) -> str | None:
        return self._api.web_origin

    def is_signed(self, token: str, camera_id: str) -> bool:
        return self._tokens.is_signed(token, camera_id)

    def who(self, token: str, camera_id: str) -> str:
        """Every request goes through this first."""
        try:
            return self._tokens.viewer(token, camera_id)
        except Denied as denied:
            if denied.reason == "privacy":
                with self._lock:
                    self._close(camera_id)
                self._on_privacy()
                raise Refusal(403, "PRIVACY_MODE", "Privacy mode is on for this camera.") from None
            if denied.reason == "invalid":
                raise Refusal(401, "STREAM_TOKEN_INVALID", "This live-view link is not valid or has expired.") from None
            raise Refusal(503, "CHECK_FAILED", "The backend cannot be reached to check this live view.") from None

    def _camera(self, camera_id: str) -> CameraView:
        camera = self._cameras.get(camera_id)
        if camera is None:  # a new camera, or privacy mode was just switched off: known in a few seconds
            raise Refusal(503, "NOT_READY", "The camera is not connected yet.")
        return camera

    def session(self, camera_id: str, viewer: str) -> str:
        """Opens the camera for this viewer, or keeps it open. Returns the state for the player."""
        finding = self._camera(camera_id).finding
        if finding is None:
            return "starting"
        if finding.health != "ok":
            return "offline" if finding.health == "no_response" and not finding.unsupported_codec else "error"
        return self._watch(camera_id, viewer).state

    def _watch(self, camera_id: str, viewer: str) -> Feed:
        with self._lock:
            camera = self._camera(camera_id)
            if not self._ready or self._stop.is_set():
                raise Refusal(503, "NOT_READY", "Live video is starting.")
            if (camera_id, viewer) not in self._viewers:
                watched = {c for c, _ in self._viewers} | {camera_id}
                watching = {v for _, v in self._viewers} | {viewer}
                if len(watching) > self._limits.viewers:
                    raise Refusal(503, "TOO_MANY_VIEWERS", f"Only {self._limits.viewers} browsers can watch at once.")
                if len(watched) > self._limits.cameras:
                    raise Refusal(503, "TOO_MANY_CAMERAS", f"Only {self._limits.cameras} cameras can play at once.")
            self._viewers[camera_id, viewer] = time.monotonic()
            feed = self._feeds.get(camera_id)
            if feed is None:
                feed = self._feeds[camera_id] = self._open(camera)
            return feed

    def file(self, camera_id: str, viewer: str, name: str) -> bytes:
        feed = self._watch(camera_id, viewer)
        try:
            return feed.playlist() if name == "video.m3u8" else feed.piece(name)
        except NotReady:
            raise Refusal(404, "NOT_READY", "This part of the video does not exist.") from None

    def picture(self, camera_id: str) -> bytes:
        """One picture for the zone editor, from the connection that is open anyway."""
        picture = self._camera(camera_id).picture()
        if picture is None:
            raise Refusal(503, "NO_PICTURE", "The camera sends no picture at the moment.")
        return picture
