"""The daily evidence cleanup: its endpoint, token, failures and two runs at once; and System health."""

import re
import threading
import time
from collections.abc import Iterator
from datetime import timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
import yaml
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app import clock
from app.config import API_VERSION, get_settings
from app.db import new_session
from app.maintenance import CleanupFailed, evidence_cleanup
from scripts import onprem_simulator as simulator
from tests.conftest import API, Account, login, make_camera, make_property
from tests.fake_supabase import FakeSupabase
from tests.test_cameras import machine_token
from tests.test_events import answer, saved
from tests.test_events import cam as cam
from tests.test_events import home as home
from tests.test_events import machine as machine
from tests.test_events import owner as owner
from tests.test_evidence import upload
from tests.test_zones import Headers, fields

TOKEN = "test-maintenance-token-0123456789-abcdef"
URL = f"{API}/maintenance/evidence-cleanup"
WORKFLOW = Path(__file__).resolve().parents[2] / ".github" / "workflows" / "evidence-cleanup.yml"


def use_token(monkeypatch: pytest.MonkeyPatch, value: str) -> None:
    monkeypatch.setenv("MAINTENANCE_TOKEN", value)
    get_settings.cache_clear()


@pytest.fixture
def token(monkeypatch: pytest.MonkeyPatch) -> Iterator[Headers]:
    use_token(monkeypatch, TOKEN)
    yield {"Authorization": f"Bearer {TOKEN}"}
    monkeypatch.undo()
    get_settings.cache_clear()


def files_left(db: Session) -> int:
    db.rollback()
    return int(db.execute(text("SELECT count(*) FROM evidence_files")).scalar_one())


def runs(db: Session) -> list[tuple[bool, int]]:
    db.rollback()
    return [tuple(r) for r in db.execute(text("SELECT ok, files_deleted FROM cleanup_runs ORDER BY id"))]


def old_files(client: TestClient, machine: Headers, supabase: FakeSupabase, camera_id: str, count: int,
              db: Session) -> list[str]:
    paths = [upload(client, machine, supabase, camera_id)["path"] for _ in range(count)]
    db.execute(text("UPDATE evidence_files SET captured_at = captured_at - interval '31 days'"))
    db.commit()
    return paths


# --- The endpoint ---------------------------------------------------------------


def test_deletes_old_files_and_nothing_else(client: TestClient, owner: Headers, cam: dict[str, Any], machine: Headers,
                                            supabase: FakeSupabase, db: Session, token: Headers) -> None:
    item = upload(client, machine, supabase, cam["id"])
    event_id = saved(client, machine, cam["id"], evidence_id=item["evidence_id"])
    incident = client.post(f"{API}/incidents", headers=owner,
                           json={"title": "Gate", "severity": "low", "event_id": event_id}).json()["id"]
    db.execute(text("UPDATE evidence_files SET captured_at = captured_at - interval '31 days'"))
    db.commit()
    new = upload(client, machine, supabase, cam["id"])
    sessions = db.execute(text("SELECT count(*) FROM user_sessions")).scalar_one()

    res = client.post(URL, headers=token)
    assert (res.status_code, res.json()) == (200, {"files_deleted": 1})
    assert supabase.objects == {new["path"]} and files_left(db) == 1
    assert db.execute(text("SELECT count(*) FROM user_sessions")).scalar_one() == sessions
    got = client.get(f"{API}/events/{event_id}", headers=owner).json()
    assert got["media"] == {"kind": "snapshot", "evidence_id": None} and got["incident_id"] == incident
    assert client.get(f"{API}/incidents/{incident}", headers=owner).json()["event_ids"] == [event_id]
    # Again: nothing left to do, and no error.
    assert client.post(URL, headers=token).json() == {"files_deleted": 0}
    assert runs(db) == [(True, 1), (True, 0)]


def test_only_the_maintenance_token_opens_it(client: TestClient, homeowner: Account, admin: Account, machine: Headers,
                                             token: Headers, db: Session) -> None:
    wrong: list[dict[str, str]] = [
        {}, {"Authorization": TOKEN}, {"Authorization": "Bearer "}, {"Authorization": f"Bearer {TOKEN}x"},
        {"Authorization": f"Bearer {TOKEN[:-1]}"}, machine, login(client, admin), login(client, homeowner)]
    for headers in wrong:
        assert answer(client.post(URL, headers=headers)) == (401, "UNAUTHORIZED")
    odd = client.post(URL, headers={"Authorization": b"Bearer \xff\xfe"})  # type: ignore[dict-item]
    assert answer(odd) == (401, "UNAUTHORIZED")
    assert client.get(URL, headers=token).status_code == 405
    # And the token opens nothing else.
    for path in ("/me", "/admin/system-health", "/machine/cameras"):
        assert client.get(f"{API}{path}", headers=token).status_code == 401
    assert runs(db) == []


@pytest.mark.parametrize("value", ["", "   ", "too-short"])
def test_off_without_a_good_token(client: TestClient, monkeypatch: pytest.MonkeyPatch, token: Headers, db: Session,
                                  value: str) -> None:
    use_token(monkeypatch, value)
    for sent in (value, TOKEN):
        assert answer(client.post(URL, headers={"Authorization": f"Bearer {sent}"})) == (503, "CLEANUP_OFF")
    assert client.get("/health").status_code == 200
    assert runs(db) == []


# --- Failures and two runs at once -------------------------------------------------


def test_a_storage_failure_keeps_the_rows_for_the_next_day(client: TestClient, cam: dict[str, Any], machine: Headers,
                                                           supabase: FakeSupabase, db: Session, token: Headers) -> None:
    old_files(client, machine, supabase, cam["id"], 3, db)
    supabase.down = True
    assert answer(client.post(URL, headers=token)) == (503, "SERVER_ERROR")
    assert files_left(db) == 3 and len(supabase.objects) == 3
    supabase.down = False
    assert client.post(URL, headers=token).json() == {"files_deleted": 3}
    assert files_left(db) == 0 and supabase.objects == set()
    assert runs(db) == [(False, 0), (True, 3)]


def test_a_failure_halfway_keeps_only_what_is_left(client: TestClient, cam: dict[str, Any], machine: Headers,
                                                   supabase: FakeSupabase, db: Session,
                                                   monkeypatch: pytest.MonkeyPatch) -> None:
    old_files(client, machine, supabase, cam["id"], 5, db)
    remove = supabase.storage_remove

    def fails_later(bucket: str, paths: list[str]) -> None:
        remove(bucket, paths)
        supabase.down = True

    monkeypatch.setattr(supabase, "storage_remove", fails_later)
    with pytest.raises(CleanupFailed):
        evidence_cleanup(db, supabase, batch=2)
    # Every row that is left still has its file, and the other way round.
    left = set(db.execute(text("SELECT storage_path FROM evidence_files")).scalars())
    assert left == supabase.objects and len(left) == 3
    assert runs(db) == [(False, 2)]


def test_two_runs_at_once(client: TestClient, cam: dict[str, Any], machine: Headers, supabase: FakeSupabase,
                          db: Session, token: Headers, monkeypatch: pytest.MonkeyPatch) -> None:
    paths = old_files(client, machine, supabase, cam["id"], 4, db)
    remove = supabase.storage_remove
    meet = threading.Barrier(2, timeout=10)
    removed: list[str] = []

    def slow(bucket: str, batch: list[str]) -> None:
        meet.wait()  # both runs hold their files at this moment
        removed.extend(batch)
        remove(bucket, batch)

    monkeypatch.setattr(supabase, "storage_remove", slow)
    results: list[int] = []

    def run() -> None:
        with new_session() as session:
            results.append(evidence_cleanup(session, supabase, batch=2).files_deleted)

    threads = [threading.Thread(target=run) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(20)
    assert results == [2, 2]
    assert sorted(removed) == sorted(paths)  # each file once
    assert files_left(db) == 0 and runs(db) == [(True, 2), (True, 2)]


def test_a_second_run_leaves_the_files_of_the_first_alone(client: TestClient, cam: dict[str, Any], machine: Headers,
                                                          supabase: FakeSupabase, db: Session, token: Headers) -> None:
    old_files(client, machine, supabase, cam["id"], 2, db)
    db.execute(text("SELECT id FROM evidence_files FOR UPDATE"))  # the first run is still busy
    assert client.post(URL, headers=token).json() == {"files_deleted": 0}
    assert len(supabase.objects) == 2
    db.rollback()


def test_removing_a_camera_waits_for_the_cleanup(client: TestClient, owner: Headers, cam: dict[str, Any],
                                                 machine: Headers, supabase: FakeSupabase, db: Session) -> None:
    """Both change the same evidence rows and events, and neither may block the other for ever."""
    item = upload(client, machine, supabase, cam["id"])
    saved(client, machine, cam["id"], evidence_id=item["evidence_id"])
    db.execute(text("SELECT id FROM evidence_files FOR UPDATE"))  # the cleanup has its files
    answers: list[httpx.Response] = []
    thread = threading.Thread(target=lambda: answers.append(client.delete(f"{API}/cameras/{cam['id']}", headers=owner)))
    thread.start()
    deadline = time.monotonic() + 10
    waiting = 0
    while not waiting and time.monotonic() < deadline:
        with new_session() as other:
            waiting = other.execute(text("SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() "
                                         "AND wait_event_type = 'Lock'")).scalar_one()
        time.sleep(0.05)
    assert waiting == 1
    db.execute(text("DELETE FROM evidence_files"))  # and now deletes their rows, which also changes the event
    db.commit()
    thread.join(15)
    assert [a.status_code for a in answers] == [204]


# --- The workflow -------------------------------------------------------------------


def test_the_workflow_runs_only_on_schedule_or_by_hand() -> None:
    source = WORKFLOW.read_text(encoding="utf-8")
    flow = yaml.safe_load(source)
    triggers = flow[True]  # YAML reads the key "on" as true
    assert set(triggers) == {"schedule", "workflow_dispatch"}
    assert len(triggers["schedule"]) == 1
    assert flow["permissions"] == {}
    assert "pull_request" not in source and "set -x" not in source and "curl -v" not in source
    assert re.findall(r"secrets\.\w+", source) == ["secrets.MAINTENANCE_TOKEN"]
    for job in flow["jobs"].values():
        assert "continue-on-error" not in job
        for step in job["steps"]:
            assert "continue-on-error" not in step
            assert "secrets." not in step["run"] and "${{" not in step["run"]  # only through env
    assert URL in source


# --- System health --------------------------------------------------------------------


def health(client: TestClient, admin: Headers) -> dict[str, Any]:
    res = client.get(f"{API}/admin/system-health", headers=admin)
    assert res.status_code == 200, res.text
    return dict(res.json())


def test_system_health_is_for_administrators_only(client: TestClient, owner: Headers, machine: Headers) -> None:
    refused = client.get(f"{API}/admin/system-health", headers=owner)
    assert answer(refused) == (403, "FORBIDDEN")
    assert refused.json() == client.get(f"{API}/admin/settings", headers=owner).json()  # the usual refusal
    assert client.get(f"{API}/admin/system-health").status_code == 401
    assert client.get(f"{API}/admin/system-health", headers=machine).status_code == 401


def test_system_health_says_what_was_never_reported(client: TestClient, admin: Account, homeowner: Account,
                                                    capsys: pytest.CaptureFixture[str]) -> None:
    boss = login(client, admin)
    h = health(client, boss)
    assert h["machines"] == [] and h["api_version"] == API_VERSION
    assert h["database"]["state"] == "healthy"
    assert 0 < h["database"]["response_ms"] < 1000
    assert 1 <= h["database"]["connections"] < h["database"]["max_connections"]
    assert h["cleanup"] == {"state": "down", "enabled": False, "last_run_at": None, "last_success_at": None,
                            "files_deleted": None, "message": "Off: MAINTENANCE_TOKEN is not set on the server."}
    owner = login(client, homeowner)
    home = make_property(client, owner)
    machine_token(capsys, home["id"])
    m = health(client, boss)["machines"][0]
    assert (m["state"], m["last_contact_at"], m["software_version"]) == ("unknown", None, None)
    assert m["message"] == "This machine has never contacted the server."
    assert (m["owner_name"], m["property_name"], m["cameras_total"]) == ("Ayesha Khan", "Home, Lahore", 0)


def test_system_health_follows_the_machine(client: TestClient, admin: Account, owner: Headers, home: dict[str, Any],
                                           cam: dict[str, Any], machine: Headers) -> None:
    make_camera(client, owner, home["id"], "Backyard", "rtsp://192.168.1.9/yard")
    boss = login(client, admin)
    client.post(f"{API}/machine/status", headers=machine, json={"cameras": [{"camera_id": cam["id"], "health": "ok"}]})
    m = health(client, boss)["machines"][0]
    assert (m["state"], m["cameras_online"], m["cameras_total"]) == ("degraded", 1, 2)
    assert m["message"] == "1 camera is not online." and m["software_version"] is None
    assert m["last_contact_at"] is not None

    api = TestClient(client.app, base_url=f"http://localhost:8000{API}", headers=machine)
    simulator.one_round(api, {})  # type: ignore[arg-type]
    m = health(client, boss)["machines"][0]
    assert (m["state"], m["cameras_online"], m["message"]) == ("healthy", 2, None)
    assert m["software_version"] == simulator.VERSION
    # An older machine that does not send its version does not erase it.
    client.post(f"{API}/machine/status", headers=machine, json={"cameras": []})
    assert health(client, boss)["machines"][0]["software_version"] == simulator.VERSION

    clock.advance(timedelta(minutes=3))
    m = health(client, boss)["machines"][0]
    assert (m["state"], m["cameras_online"]) == ("down", 0)


def test_the_machine_version_is_checked(client: TestClient, machine: Headers) -> None:
    for bad in ("", "x" * 41, "<b>1</b>", "1.0\n"):
        res = client.post(f"{API}/machine/status", headers=machine, json={"cameras": [], "software_version": bad})
        assert "software_version" in fields(res), bad


def test_system_health_follows_the_cleanup(client: TestClient, admin: Account, cam: dict[str, Any], machine: Headers,
                                           supabase: FakeSupabase, db: Session, token: Headers) -> None:
    def cleanup() -> dict[str, Any]:
        return dict(health(client, login(client, admin))["cleanup"])

    assert (cleanup()["state"], cleanup()["message"]) == ("unknown", "It has never run.")
    client.post(URL, headers=token)
    good = cleanup()
    assert (good["state"], good["files_deleted"]) == ("healthy", 0) and good["last_run_at"] == good["last_success_at"]
    clock.advance(timedelta(hours=37))
    assert "more than 36 hours" in cleanup()["message"]
    clock.advance(timedelta(hours=1))
    boss = login(client, admin)
    old_files(client, machine, supabase, cam["id"], 1, db)
    supabase.down = True
    assert client.post(URL, headers=token).status_code == 503
    bad = health(client, boss)["cleanup"]
    assert bad["state"] == "degraded" and bad["last_success_at"] == good["last_success_at"] != bad["last_run_at"]


def test_nothing_secret_in_the_answers(client: TestClient, admin: Account, cam: dict[str, Any], machine: Headers,
                                       token: Headers) -> None:
    answers: list[httpx.Response] = [
        client.get(f"{API}/admin/system-health", headers=login(client, admin)), client.post(URL, headers=token)]
    for res in answers:
        assert res.status_code == 200
        for secret in (TOKEN, "rtsp://", machine["Authorization"].split()[1], "127.0.0.1", "postgres"):
            assert secret not in res.text
