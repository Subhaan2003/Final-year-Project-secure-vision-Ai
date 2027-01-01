"""WHERE THE AI PLUGS IN. Nothing is analysed yet.

To add the AI later: write a class with the two methods of `Detector` and return it from
`create_detector()`. Nothing else in the service has to change. Reading the cameras (camera.py, video.py)
stays separate: cameras only hand over their newest picture and never wait for the AI.
"""

import logging
import threading
from dataclasses import dataclass
from datetime import datetime
from typing import Protocol

import numpy as np
import numpy.typing as npt
from av.video.frame import VideoFrame

from securevision_onprem.models import CameraSettings

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class Picture:
    # AI switches, sensitivity and zones, as they are now.
    camera: CameraSettings
    # Height x width x 3, blue-green-red (as OpenCV uses it), in the camera's own size.
    image: npt.NDArray[np.uint8]
    taken_at: datetime


class Detector(Protocol):
    def process(self, picture: Picture) -> None:
        """Look at one picture. May be slow: older pictures are skipped. Called by one thread only."""

    def forget(self, camera_id: str) -> None:
        """The video of this camera stopped (also for privacy mode): drop everything about it."""


def create_detector() -> Detector | None:
    """None: no AI, so pictures are not even decoded."""
    return None


class DetectionRunner:
    """Runs the detector in its own thread. Keeps only the newest picture of each camera."""

    def __init__(self, detector: Detector) -> None:
        self._detector = detector
        self._changed = threading.Condition()
        self._newest: dict[str, tuple[CameraSettings, VideoFrame, datetime]] = {}
        self._forget: set[str] = set()
        self._stopping = False
        self._thread = threading.Thread(target=self._run, name="detection", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def offer(self, camera: CameraSettings, frame: VideoFrame, taken_at: datetime) -> None:
        """Called by the cameras. Never waits for the detector."""
        with self._changed:
            self._newest.pop(camera.id, None)  # to the end: every camera gets its turn
            self._newest[camera.id] = (camera, frame, taken_at)
            self._changed.notify()

    def forget(self, camera_id: str) -> None:
        with self._changed:
            self._newest.pop(camera_id, None)
            self._forget.add(camera_id)
            self._changed.notify()

    def stop(self) -> None:
        with self._changed:
            self._stopping = True
            self._changed.notify()
        self._thread.join(timeout=5)

    def _run(self) -> None:
        while True:
            with self._changed:
                self._changed.wait_for(lambda: self._stopping or self._newest or self._forget)
                if self._stopping:
                    return
                forget, self._forget = self._forget, set()
                item = self._newest.pop(next(iter(self._newest))) if self._newest else None
            try:
                for camera_id in forget:
                    self._detector.forget(camera_id)
                if item is not None:
                    camera, frame, taken_at = item
                    image = frame.to_ndarray(format="bgr24").astype(np.uint8, copy=False)
                    self._detector.process(Picture(camera, image, taken_at))
            except Exception as exc:  # an AI problem must not stop the cameras
                log.error("The detector failed (%s). The cameras keep running.", type(exc).__name__)
