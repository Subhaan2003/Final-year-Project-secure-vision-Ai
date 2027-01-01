"""One camera in its own thread: connect, watch the video, reconnect. A broken camera only affects itself."""

import logging
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime

from securevision_onprem.detection import DetectionRunner
from securevision_onprem.models import OK, Camera, CameraSettings, Connection, Finding
from securevision_onprem.rtsp import ask_camera
from securevision_onprem.video import VideoLost, VideoStream, pictures

log = logging.getLogger(__name__)

NO_VIDEO = Finding("no_response", "The camera answers, but no video arrives.")
UNSTABLE = Finding("no_response", "The video keeps stopping.")
UNKNOWN_ERROR = Finding("no_response", "The camera could not be read because of an unexpected problem.")


@dataclass(frozen=True)
class Waits:
    """Seconds between two tries. The last one repeats."""

    normal: tuple[float, ...] = (2, 4, 8, 16, 32, 60)
    # Longer, because many cameras lock the account after too many wrong passwords.
    wrong_login: tuple[float, ...] = (15, 30, 60, 120, 300)
    # Video that lasted this long counts as a good connection: the waits start from the beginning.
    good_after: float = 30
    read_timeout: float = 10


class CameraWorker:
    def __init__(self, camera: Camera, on_change: Callable[[], None], detection: DetectionRunner | None,
                 waits: Waits) -> None:
        self.connection = camera.connection
        self.settings: CameraSettings = camera.settings  # replaced when the Homeowner changes something
        # None: not known yet, so there is nothing to report.
        self.finding: Finding | None = None
        self.last_video_at: datetime | None = None
        self._on_change = on_change
        self._detection = detection
        self._waits = waits
        self._stop = threading.Event()
        self._wake = threading.Event()
        self._thread = threading.Thread(target=self._run, name="camera", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        """Returns at once; the connection closes with the next piece of video or after the read timeout."""
        self._stop.set()
        self._wake.set()

    def join(self, timeout: float) -> bool:
        self._thread.join(timeout)
        return not self._thread.is_alive()

    def try_now(self) -> None:
        """Do not wait for the next try, e.g. after a connection test."""
        if self.finding is not OK:
            self.finding = None
            self._wake.set()

    def _set(self, finding: Finding) -> None:
        if self._stop.is_set() or finding == self.finding:
            return
        self.finding = finding
        level = logging.INFO if finding.health == "ok" else logging.WARNING
        log.log(level, "%s: %s", self.settings.name, finding.detail)
        self._on_change()

    def _run(self) -> None:
        failures = 0
        while not self._stop.is_set():
            self._wake.clear()
            if self._stop.is_set():  # stop() may have come just before clear()
                break
            try:
                finding = ask_camera(self.connection)
                if finding is OK:
                    seconds = self._watch()
                    if self._stop.is_set():
                        break
                    if seconds is not None and seconds >= self._waits.good_after:
                        failures = 0
                        continue  # a good connection dropped: look again at once, before telling anybody
                    finding = NO_VIDEO if seconds is None else UNSTABLE
            except Exception as exc:  # never let one camera end its thread; the text may hold secrets
                log.error("%s: unexpected problem (%s).", self.settings.name, type(exc).__name__)
                finding = UNKNOWN_ERROR
            self._set(finding)
            waits = self._waits.wrong_login if finding.health == "auth_failed" else self._waits.normal
            self._wake.wait(waits[min(failures, len(waits) - 1)])
            failures += 1

    def _watch(self) -> float | None:
        """Reads video until it stops. Returns how many seconds it lasted, or None without any video."""
        started = None
        try:
            with VideoStream(self.connection, read_timeout=self._waits.read_timeout) as video:
                for packet in video.packets():
                    if self._stop.is_set():
                        break
                    if started is None:
                        started = time.monotonic()
                    self.last_video_at = datetime.now(UTC)
                    self._set(OK)
                    if self._detection is not None:
                        for picture in pictures(packet):
                            self._detection.offer(self.settings, picture, self.last_video_at)
        except VideoLost:
            pass
        finally:
            if self._detection is not None:
                self._detection.forget(self.settings.id)
        return None if started is None else time.monotonic() - started


def full_check(connection: Connection) -> Finding:
    """For connection tests: the camera must answer and really send video."""
    finding = ask_camera(connection)
    if finding is not OK:
        return finding
    try:
        with VideoStream(connection) as video:
            next(video.packets())
    except VideoLost:
        return NO_VIDEO
    return OK
