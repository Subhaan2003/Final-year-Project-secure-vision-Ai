"""The running service: three regular calls to the backend, and one worker for each camera."""

import logging
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from securevision_onprem.api import ApiProblem, BackendApi, Refused, TokenRejected
from securevision_onprem.camera import CameraWorker, Waits, full_check
from securevision_onprem.detection import DetectionRunner, Detector
from securevision_onprem.live import LiveVideo
from securevision_onprem.models import OK, Camera, Finding, Job

log = logging.getLogger(__name__)

PRIVACY = Finding("no_response", "Privacy mode is on, so the camera is not contacted.")


@dataclass(frozen=True)
class Timing:
    """Seconds. Status must reach the backend at least every 30; a camera counts as offline after 120."""

    jobs: float = 5
    cameras: float = 10
    status: float = 15
    # After a failed call: 5, 10, 20, 30, 30, ...
    first_retry: float = 5
    longest_retry: float = 30
    wrong_token: float = 60
    waits: Waits = field(default_factory=Waits)


class Service:
    def __init__(self, api: BackendApi, detector: Detector | None = None, timing: Timing | None = None,
                 live: LiveVideo | None = None) -> None:
        self._api = api
        self._timing = timing or Timing()
        self._detection = DetectionRunner(detector) if detector else None
        self._live = live
        self._workers: dict[str, CameraWorker] = {}
        self._cameras: dict[str, Camera] = {}
        self._stopping_workers: list[CameraWorker] = []
        self._jobs: dict[str, Finding | None] = {}  # None: the test is still running
        self._lock = threading.RLock()
        self._sync_lock = threading.Lock()
        self._stop = threading.Event()
        self._wake = {name: threading.Event() for name in ("cameras", "jobs", "status")}
        # For each of the three calls: what is wrong, or None.
        self._problems: dict[str, str | None] = dict.fromkeys(self._wake, "Connecting to the backend…")
        self._threads: list[threading.Thread] = []

    # --- start and stop --------------------------------------------------------------------------

    def start(self) -> None:
        if self._detection:
            self._detection.start()
        if self._live:
            self._live.start(on_change=self._wake["status"].set, on_privacy=self._wake["cameras"].set)
        for name, seconds, work in (("cameras", self._timing.cameras, self.sync_cameras),
                                    ("jobs", self._timing.jobs, self._do_jobs),
                                    ("status", self._timing.status, self._report)):
            thread = threading.Thread(target=self._repeat, args=(name, seconds, work), name=name,
                                      daemon=True)
            thread.start()
            self._threads.append(thread)

    def stop(self, timeout: float = 15) -> bool:
        """Closes every camera connection. True: everything ended."""
        self._stop.set()
        for event in self._wake.values():
            event.set()
        if self._live:
            self._live.stop()
        with self._lock:
            workers = [*self._workers.values(), *self._stopping_workers]
            self._workers.clear()
        for worker in workers:
            worker.stop()
        deadline = time.monotonic() + timeout
        ended = all([w.join(max(0.1, deadline - time.monotonic())) for w in workers])
        for thread in self._threads:
            thread.join(max(0.1, deadline - time.monotonic()))
        if self._detection:
            self._detection.stop()
        return ended and not any(t.is_alive() for t in self._threads)

    def _repeat(self, name: str, seconds: float, work: Callable[[], None]) -> None:
        wake = self._wake[name]
        failures = 0
        while not self._stop.is_set():
            wake.clear()
            if self._stop.is_set():  # stop() may have come just before clear()
                return
            wait = seconds
            try:
                work()
                failures = 0
                self._note(name, None)
            except TokenRejected as problem:
                self._note(name, str(problem))
                self._drop_all_cameras()
                wait = self._timing.wrong_token
            except ApiProblem as problem:
                self._note(name, str(problem))
                wait = min(self._timing.first_retry * 2**min(failures, 10), self._timing.longest_retry)
                failures += 1
            except Exception as exc:  # the text may hold secrets
                log.error("Unexpected problem (%s). Trying again.", type(exc).__name__)
            wake.wait(wait)

    def _note(self, name: str, problem: str | None) -> None:
        """Logs only changes, so a long internet failure is one line."""
        with self._lock:
            before = self._problem()
            self._problems[name] = problem
            now = self._problem()
        if now != before and not self._stop.is_set():
            log.log(logging.WARNING if now else logging.INFO, now or "Connected to the backend.")

    def _problem(self) -> str | None:
        return next((p for p in self._problems.values() if p), None)

    # --- cameras ---------------------------------------------------------------------------------

    def sync_cameras(self) -> None:
        """Starts, changes and stops cameras so that they match the backend."""
        with self._sync_lock:
            wanted = {c.settings.id: c for c in self._api.cameras()}
            with self._lock:
                if self._stop.is_set():
                    return
                for camera_id, worker in list(self._workers.items()):
                    camera = wanted.get(camera_id)
                    if camera is None or camera.privacy_mode or camera.connection != worker.connection:
                        why = ("removed" if camera is None else "privacy mode is on, disconnected"
                               if camera.privacy_mode else "new connection details")
                        log.info("%s: %s.", worker.settings.name, why)
                        self._stop_worker(camera_id)
                    else:
                        worker.settings = camera.settings
                for camera_id, camera in wanted.items():
                    if not camera.privacy_mode and camera_id not in self._workers:
                        log.info("%s: connecting.", camera.settings.name)
                        worker = CameraWorker(camera, self._wake["status"].set, self._detection, self._timing.waits)
                        self._workers[camera_id] = worker
                        worker.start()
                self._cameras = wanted
                self._stopping_workers = [w for w in self._stopping_workers if not w.join(0)]
                self._update_live()

    def _update_live(self) -> None:
        if self._live:
            self._live.update(self._workers)  # has no camera that is in privacy mode

    def _stop_worker(self, camera_id: str) -> None:
        worker = self._workers.pop(camera_id)
        worker.stop()
        self._stopping_workers.append(worker)

    def _drop_all_cameras(self) -> None:
        """This machine is not allowed (any more), so it must not watch the cameras either."""
        with self._lock:
            if self._workers:
                log.warning("All cameras are disconnected, because the machine token is not accepted.")
            for camera_id in list(self._workers):
                self._stop_worker(camera_id)
            self._cameras = {}
            self._update_live()

    def _report(self) -> None:
        with self._lock:
            findings = {i: w.finding for i, w in self._workers.items() if w.finding is not None}
        self._api.report(findings, self._live.address if self._live else None)

    # --- connection tests ------------------------------------------------------------------------

    def _do_jobs(self) -> None:
        jobs = self._api.jobs()
        with self._lock:
            new = [j for j in jobs if j.id not in self._jobs]
            # Finished elsewhere or too old: forget them.
            self._jobs = {i: f for i, f in self._jobs.items() if f is None or i in {j.id for j in jobs}}
        if new:
            self.sync_cameras()  # privacy mode may have been turned on a moment ago
        for job in new:
            with self._lock:
                self._jobs[job.id] = None
            threading.Thread(target=self._run_job, args=(job,), name="test", daemon=True).start()
        for job in jobs:  # an answer that did not get through before
            finding = self._jobs.get(job.id)
            if finding is not None:
                self._answer(job, finding)

    def _run_job(self, job: Job) -> None:
        try:
            finding = self._test(job)
        except Exception as exc:  # the text may hold secrets
            log.error("A connection test failed with an unexpected problem (%s).", type(exc).__name__)
            finding = Finding("no_response", "Unexpected problem.")
        with self._lock:
            self._jobs[job.id] = finding
        try:
            self._answer(job, finding)
        except ApiProblem as problem:
            log.warning("The result of a connection test was not sent yet. %s", problem)
            self._wake["jobs"].set()

    def _test(self, job: Job) -> Finding:
        with self._lock:
            camera, worker = self._cameras.get(job.camera_id), self._workers.get(job.camera_id)
        if camera is None or camera.privacy_mode:
            return PRIVACY
        if worker and worker.connection == job.connection:
            if worker.finding is OK:
                return OK  # its video is arriving right now; some cameras allow only one viewer
            worker.try_now()
        return full_check(job.connection)

    def _answer(self, job: Job, finding: Finding) -> None:
        try:
            self._api.job_result(job.id, finding)
        except Refused as refused:
            if refused.status not in (404, 409):
                raise
            return  # the job is gone: removed camera, or the backend stopped waiting
        finally:
            with self._lock:
                worker = self._workers.get(job.camera_id)
        name = worker.settings.name if worker else "Camera"
        log.info("%s: connection test finished. %s", name, finding.detail)
        if finding is OK and job.kind == "connection_change":
            self._wake["cameras"].set()  # the backend now uses the new details

    # --- for status.cmd --------------------------------------------------------------------------

    def summary(self) -> dict[str, Any]:
        """Names and states only. This is written to a file."""
        with self._lock:
            cameras = []
            for camera_id, camera in self._cameras.items():
                worker = self._workers.get(camera_id)
                finding = PRIVACY if camera.privacy_mode else worker.finding if worker else None
                seen = worker.last_video_at if worker else None
                cameras.append({"name": camera.settings.name, "state": finding.detail if finding else "Connecting…",
                                "last_video_at": seen.isoformat(timespec="seconds") if seen else None})
            live = (self._live.problem or "Ready") if self._live else "Off"
            return {"backend": self._problem() or "Connected", "live_video": live, "cameras": cameras,
                    "written_at": datetime.now(UTC).isoformat(timespec="seconds")}
