"""The whole service against a fake backend and real local RTSP streams."""

import functools
import itertools
import logging
import socket
import threading
import time
from collections.abc import Callable, Iterator

import pytest

from securevision_onprem import VERSION
from securevision_onprem import camera as camera_module
from securevision_onprem.camera import CameraWorker, Waits
from securevision_onprem.detection import Picture
from securevision_onprem.models import Camera, Connection, Finding
from securevision_onprem.service import Service, Timing
from tests.conftest import PASSWORD, USER, CameraServer, FakeBackend, free_port, wait_for

Run = Callable[..., Service]


def dead() -> Connection:
    return Connection(f"rtsp://127.0.0.1:{free_port()}/x", USER, PASSWORD)


def test_broken_cameras_do_not_stop_the_others(cameras: CameraServer, backend: FakeBackend, run: Run) -> None:
    backend.add("dead", dead())
    backend.add("wrong password", cameras.connection(password="nope"))
    backend.add("h265", cameras.connection("h265"))
    backend.cameras.append({"id": "nonsense"})
    backend.add("good", cameras.connection())
    backend.add("small", cameras.connection("small"))
    service = run(backend)
    wait_for(lambda: len(backend.last()) == 5, what="a report about every readable camera")
    for _ in range(3):  # and it stays like this
        report = backend.last()
        assert {i: c["health"] for i, c in report.items()} == {
            "dead": "no_response", "wrong password": "auth_failed", "h265": "no_response", "good": "ok", "small": "ok"}
        assert report["h265"]["unsupported_codec"] == "H.265"
        assert [i for i, c in report.items() if "unsupported_codec" in c] == ["h265"]
        time.sleep(0.5)
    assert backend.reports[-1]["software_version"] == VERSION
    assert {c["name"]: c["state"] for c in service.summary()["cameras"]}["good"] == "Receiving video"


def test_reports_without_cameras_and_often_enough(backend: FakeBackend, run: Run) -> None:
    run(backend)
    wait_for(lambda: len(backend.reports) >= 4)
    assert backend.reports[0]["cameras"] == []
    normal = Timing()
    assert normal.status + 8 < 30  # also when one call takes as long as it may (8 s)


def test_camera_drops_and_comes_back(own_cameras: CameraServer, backend: FakeBackend, run: Run) -> None:
    own_cameras.start("small")
    backend.add("gate", own_cameras.connection("small"))
    run(backend)
    wait_for(lambda: backend.health("gate") == "ok")
    own_cameras.stop()
    wait_for(lambda: backend.health("gate") == "no_response")
    own_cameras.start("small")
    wait_for(lambda: backend.health("gate") == "ok")


def test_video_that_freezes(own_cameras: CameraServer, backend: FakeBackend, run: Run) -> None:
    """The connection stays open but nothing arrives any more, as when the Wi-Fi is gone."""
    own_cameras.start("small")
    backend.add("gate", own_cameras.connection("small"))
    run(backend)
    wait_for(lambda: backend.health("gate") == "ok")
    own_cameras._running.clear()  # the picture stops; the server stays
    wait_for(lambda: backend.health("gate") == "no_response")


def test_waits_get_longer(monkeypatch: pytest.MonkeyPatch, cameras: CameraServer) -> None:
    waits = Waits()
    assert waits.normal == (2, 4, 8, 16, 32, 60) and waits.wrong_login == (15, 30, 60, 120, 300)
    for health, short in (("no_response", Waits(normal=(0.1, 0.3, 0.6))), ("auth_failed", Waits(wrong_login=(0.1, 0.3, 0.6)))):
        tries: list[float] = []

        def ask(_: Connection, tries: list[float] = tries, health: str = health) -> Finding:
            tries.append(time.monotonic())
            return Finding(health, "")  # type: ignore[arg-type]

        monkeypatch.setattr(camera_module, "ask_camera", ask)
        item = {"id": "a", "name": "a", "privacy_mode": False, "rtsp_url": "rtsp://x/", "username": "u", "password": "p"}
        worker = CameraWorker(Camera.from_api(item), lambda: None, None, short)
        worker.start()
        wait_for(functools.partial(lambda t: len(t) == 5, tries))
        worker.stop()
        assert worker.join(1)
        gaps = [b - a for a, b in itertools.pairwise(tries)]
        assert [round(g, 1) for g in gaps] == pytest.approx([0.1, 0.3, 0.6, 0.6], abs=0.11)


def test_internet_drops(cameras: CameraServer, backend: FakeBackend, run: Run, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.INFO)
    backend.add("gate", cameras.connection())
    service = run(backend)
    wait_for(lambda: backend.health("gate") == "ok")
    wait_for(lambda: service.summary()["backend"] == "Connected")
    worker = service._workers["gate"]
    backend.stop()
    wait_for(lambda: "cannot be reached" in service.summary()["backend"])
    time.sleep(1)
    assert worker.finding is not None and worker.finding.health == "ok"  # the camera keeps running
    count = len(backend.reports)
    backend.start()
    wait_for(lambda: len(backend.reports) > count and backend.health("gate") == "ok")
    wait_for(lambda: service.summary()["backend"] == "Connected")
    assert service._workers["gate"] is worker
    assert sum("cannot be reached" in m for m in caplog.messages) == 1  # one line, not one per try
    backend.error = 503
    wait_for(lambda: "error 503" in service.summary()["backend"])


def test_starts_without_internet(cameras: CameraServer, backend: FakeBackend, run: Run) -> None:
    backend.add("gate", cameras.connection())
    backend.stop()
    run(backend)
    time.sleep(0.7)
    backend.start()
    wait_for(lambda: backend.health("gate") == "ok")


def test_privacy_mode(own_cameras: CameraServer, backend: FakeBackend, run: Run) -> None:
    # First a "camera" that only notices whether anybody contacts it at all.
    with socket.create_server(("127.0.0.1", 0)) as listener:
        listener.settimeout(1)
        private = Connection(f"rtsp://127.0.0.1:{listener.getsockname()[1]}/x", USER, PASSWORD)
        backend.add("gate", private, privacy=True)
        service = run(backend)
        wait_for(lambda: len(backend.reports) >= 3)
        backend.add_job("j1", "gate", private)
        backend.add_job("j2", "gate", private, "connection_change")
        wait_for(lambda: len(backend.results) == 2)
        assert backend.result("j1") == backend.result("j2") == {"health": "no_response"}
        with pytest.raises(TimeoutError):
            listener.accept()
    assert all(r["cameras"] == [] for r in backend.reports)  # nothing is claimed about it
    assert "Privacy mode" in service.summary()["cameras"][0]["state"]

    own_cameras.start("small")
    backend.cameras = []
    gate = backend.add("gate", own_cameras.connection("small"))
    wait_for(lambda: backend.health("gate") == "ok" and own_cameras.viewers() == 1)
    gate["privacy_mode"] = True
    wait_for(lambda: own_cameras.viewers() == 0, seconds=3, what="disconnected")
    wait_for(lambda: backend.last() == {})
    time.sleep(1)
    assert own_cameras.viewers() == 0


def test_connection_tests_and_new_details(cameras: CameraServer, backend: FakeBackend, run: Run) -> None:
    gate = backend.add("gate", cameras.connection(password="old"))
    run(backend)
    wait_for(lambda: backend.health("gate") == "auth_failed")
    for job, connection, expected in (
        ("t-wrong", cameras.connection(password="old"), {"health": "auth_failed"}),
        ("t-dead", dead(), {"health": "no_response"}),
        ("t-h265", cameras.connection("h265"), {"health": "no_response", "unsupported_codec": "H.265"}),
        ("t-ok", cameras.connection(), {"health": "ok"}),
    ):
        backend.add_job(job, "gate", connection, "connection_change")
        wait_for(functools.partial(backend.result, job), what=job)
        assert backend.result(job) == expected
    gate["password"] = PASSWORD  # the backend now uses the new details
    wait_for(lambda: backend.health("gate") == "ok")
    backend.add_job("again", "gate", cameras.connection())
    wait_for(lambda: backend.result("again") == {"health": "ok"})
    assert len(backend.results) == 5  # every test was answered once


def test_result_is_sent_later_when_the_internet_was_gone(backend: FakeBackend, run: Run) -> None:
    gone = dead()
    backend.add("gate", gone)
    service = run(backend)
    wait_for(lambda: backend.health("gate"))
    answer, tries = service._api.job_result, []

    def flaky(job_id: str, finding: Finding) -> None:
        tries.append(job_id)
        if len(tries) < 3:
            from securevision_onprem.api import Unreachable
            raise Unreachable("gone")
        answer(job_id, finding)

    service._api.job_result = flaky  # type: ignore[method-assign]
    backend.add_job("j", "gate", gone)
    wait_for(lambda: backend.result("j") == {"health": "no_response"})
    assert len(tries) == 3


def test_removed_camera_and_changed_settings(cameras: CameraServer, backend: FakeBackend, run: Run) -> None:
    gate = backend.add("gate", cameras.connection())
    backend.add("lawn", cameras.connection("small"))
    service = run(backend)
    wait_for(lambda: backend.health("gate") == backend.health("lawn") == "ok")
    worker = service._workers["gate"]
    gate["sensitivity"] = "high"
    gate["zones"] = [{"id": "z", "name": "Door", "kind": "line", "points": [[0, 0.5], [1, 0.5]], "direction": "in"}]
    wait_for(lambda: worker.settings.sensitivity == "high" and worker.settings.zones[0].points == ((0, 0.5), (1, 0.5)))
    assert service._workers["gate"] is worker  # no reconnect for that
    backend.cameras = [gate]
    wait_for(lambda: list(backend.last()) == ["gate"])


def test_token_is_not_accepted_any_more(own_cameras: CameraServer, backend: FakeBackend, run: Run) -> None:
    own_cameras.start("small")
    backend.add("gate", own_cameras.connection("small"))
    service = run(backend)
    wait_for(lambda: own_cameras.viewers() == 1)
    backend.token = "another"
    wait_for(lambda: own_cameras.viewers() == 0)
    assert "does not accept the machine token" in service.summary()["backend"]


@pytest.fixture(params=[False, True], ids=["ignores the field", "refuses the field"])
def old_backend(request: pytest.FixtureRequest) -> Iterator[FakeBackend]:
    """The API from before migration 0007."""
    server = FakeBackend(knows_codec=False, strict=request.param)
    server.start()
    yield server
    server.stop()


def test_old_backend(cameras: CameraServer, old_backend: FakeBackend, run: Run) -> None:
    old_backend.add("good", cameras.connection())
    old_backend.add("h265", cameras.connection("h265"))
    run(old_backend)
    wait_for(lambda: old_backend.health("good") == "ok" and old_backend.health("h265") == "no_response")
    old_backend.add_job("j", "h265", cameras.connection("h265"))
    wait_for(lambda: old_backend.result("j"))
    assert old_backend.result("j")["health"] == "no_response"  # type: ignore[index]
    count = len(old_backend.reports)
    wait_for(lambda: len(old_backend.reports) >= count + 5)
    if old_backend.strict:
        assert old_backend.refused <= 2  # tried once (at most once per kind of call), then left out
        assert all("unsupported_codec" not in c for r in old_backend.reports for c in r["cameras"])
    else:
        assert old_backend.refused == 0


def test_notices_when_the_old_backend_was_updated(cameras: CameraServer, run: Run, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("securevision_onprem.api.TRY_NEW_FIELDS_AGAIN_AFTER", 1.0)
    server = FakeBackend(knows_codec=False, strict=True)
    server.start()
    try:
        server.add("h265", cameras.connection("h265"))
        run(server)
        wait_for(lambda: server.health("h265") == "no_response")
        server.knows_codec = True
        wait_for(lambda: server.last()["h265"].get("unsupported_codec") == "H.265")
    finally:
        server.stop()


class SlowDetector:
    """Stands in for the AI: slow, and it fails on its first picture."""

    def __init__(self) -> None:
        self.pictures: list[Picture] = []
        self.forgotten: list[str] = []
        self.threads: set[int] = set()

    def process(self, picture: Picture) -> None:
        self.threads.add(threading.get_ident())
        self.pictures.append(picture)
        if len(self.pictures) == 1:
            raise RuntimeError("AI problem")
        time.sleep(0.5)

    def forget(self, camera_id: str) -> None:
        self.forgotten.append(camera_id)


def test_ai_interface(cameras: CameraServer, backend: FakeBackend, run: Run) -> None:
    gate = backend.add("gate", cameras.connection())
    backend.add("small", cameras.connection("small"))
    detector = SlowDetector()
    run(backend, detector)
    wait_for(lambda: len(detector.pictures) >= 7)
    shapes = {p.camera.id: p.image.shape for p in detector.pictures}
    assert shapes == {"gate": (240, 320, 3), "small": (144, 176, 3)}  # both get their turn, in their own size
    assert len(detector.threads) == 1
    assert backend.health("gate") == backend.health("small") == "ok"  # the slow AI blocks no camera
    newest = [p for p in detector.pictures if p.camera.id == "gate"][-1]
    assert time.time() - newest.taken_at.timestamp() < 3  # the newest picture, not a queue
    assert not hasattr(newest.camera, "connection")  # the AI never sees a password
    gate["privacy_mode"] = True
    wait_for(lambda: "gate" in detector.forgotten)
    count = sum(p.camera.id == "gate" for p in detector.pictures)
    time.sleep(1.2)
    assert sum(p.camera.id == "gate" for p in detector.pictures) <= count + 1  # one may have been in work
