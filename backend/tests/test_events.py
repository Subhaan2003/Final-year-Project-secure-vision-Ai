"""Events from the on-premises machine, and the Homeowner's list, detail and review (phase 2, part 1)."""

import threading
import time
import uuid
from datetime import UTC, datetime, timedelta, timezone
from typing import Any
from urllib.parse import unquote, urlsplit

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session

from app import clock
from app.db import get_engine
from app.main import app
from app.maintenance import retention_cleanup
from scripts import onprem_simulator as simulator
from tests.conftest import API, Account, login, make_camera, make_property
from tests.fake_supabase import FakeSupabase
from tests.test_cameras import machine_token
from tests.test_evidence import upload
from tests.test_zones import Headers, add_zone, fields

# --- Setup ------------------------------------------------------------------


@pytest.fixture
def owner(client: TestClient, homeowner: Account) -> Headers:
    return login(client, homeowner)


@pytest.fixture
def home(client: TestClient, owner: Headers) -> dict[str, Any]:
    return make_property(client, owner)


@pytest.fixture
def cam(client: TestClient, owner: Headers, home: dict[str, Any]) -> dict[str, Any]:
    return make_camera(client, owner, home["id"])


@pytest.fixture
def machine(home: dict[str, Any], capsys: pytest.CaptureFixture[str]) -> Headers:
    return machine_token(capsys, home["id"])


@pytest.fixture
def zones(client: TestClient, owner: Headers, cam: dict[str, Any]) -> dict[str, str]:
    """One zone of every kind: kind -> id."""
    made = {k: add_zone(client, owner, cam["id"], name=k.title(), kind=k) for k in ("restricted", "loitering",
                                                                                     "exclusion")}
    made["line"] = add_zone(client, owner, cam["id"], name="Line", kind="line", points=[[0, 0.5], [1, 0.5]],
                            direction="in")
    return {k: z["id"] for k, z in made.items()}


def body(camera_id: str, **changes: Any) -> dict[str, Any]:
    return {"event_id": str(uuid.uuid4()), "type": "person", "camera_id": camera_id,
            "occurred_at": clock.iso(clock.now()), "confidence": 0.91, **changes}


def send(client: TestClient, machine: Headers, camera_id: str, **changes: Any) -> httpx.Response:
    return client.post(f"{API}/machine/events", headers=machine, json=body(camera_id, **changes))


def saved(client: TestClient, machine: Headers, camera_id: str, **changes: Any) -> str:
    res = send(client, machine, camera_id, **changes)
    assert res.status_code == 201, res.text
    return str(res.json()["id"])


def answer(res: httpx.Response) -> tuple[int, str]:
    return res.status_code, res.json()["error"]["code"]


def count(db: Session) -> int:
    db.rollback()
    return int(db.execute(text("SELECT count(*) FROM events")).scalar_one())


def allow_face_obscured(client: TestClient, owner: Headers, camera_id: str) -> None:
    res = client.put(f"{API}/cameras/{camera_id}/ai-settings", headers=owner,
                     json={"sensitivity": "medium", "face_obscured": True})
    assert res.status_code == 200, res.text


def listed(client: TestClient, owner: Headers, **params: Any) -> list[str]:
    res = client.get(f"{API}/events", headers=owner, params=params)
    assert res.status_code == 200, res.text
    return [e["id"] for e in res.json()["items"]]


# --- Saving -----------------------------------------------------------------


def test_every_event_type_reaches_the_homeowner(client: TestClient, owner: Headers, cam: dict[str, Any],
                                                machine: Headers, zones: dict[str, str],
                                                supabase: FakeSupabase) -> None:
    allow_face_obscured(client, owner, cam["id"])
    snap = upload(client, machine, supabase, cam["id"])
    clip = upload(client, machine, supabase, cam["id"], "clip")
    sent = {
        "person": {"evidence_id": snap["evidence_id"]},
        "zone_entry": {"zone_id": zones["restricted"], "evidence_id": clip["evidence_id"], "clip_seconds": 12},
        "line_crossing": {"zone_id": zones["line"]},
        "loitering": {"zone_id": zones["loitering"], "loitering_seconds": 75},
        "face_obscured": {},
        "fire_smoke": {"simulated": True},
    }
    ids = {t: saved(client, machine, cam["id"], type=t, **extra) for t, extra in sent.items()}
    got = {t: client.get(f"{API}/events/{i}", headers=owner).json() for t, i in ids.items()}
    assert all(got[t]["type"] == t and got[t]["id"].startswith("EVT-") for t in sent)
    assert got["person"]["media"] == {"kind": "snapshot", "evidence_id": snap["evidence_id"]}
    assert got["zone_entry"]["media"] == {"kind": "clip", "seconds": 12, "evidence_id": clip["evidence_id"]}
    assert got["line_crossing"]["media"] == {"kind": "none"}
    assert [got[t]["zone_name"] for t in sent] == [None, "Restricted", "Line", "Loitering", None, None]
    assert got["loitering"]["loitering_seconds"] == 75 and got["person"]["loitering_seconds"] is None
    assert [t for t in sent if got[t]["simulated"]] == ["fire_smoke"]
    p = got["person"]
    assert (p["camera_id"], p["camera_name"], p["property_name"]) == (cam["id"], "Front gate", "Home")
    assert p["confidence"] == 0.91 and p["incident_id"] is None
    assert p["review"] == {"status": "unreviewed", "reason": None, "note": None, "reviewed_at": None}


def test_a_retry_never_creates_a_second_event(client: TestClient, owner: Headers, cam: dict[str, Any],
                                              machine: Headers, db: Session) -> None:
    event = body(cam["id"])
    first = client.post(f"{API}/machine/events", headers=machine, json=event)
    assert (first.status_code, first.json()["duplicate"]) == (201, False)
    # The answer got lost and privacy mode was turned on: the retry still learns that it was saved.
    client.post(f"{API}/cameras/{cam['id']}/privacy", headers=owner, json={"enabled": True})
    again = client.post(f"{API}/machine/events", headers=machine, json=event)
    assert (again.status_code, again.json()) == (200, {"id": first.json()["id"], "duplicate": True})
    assert count(db) == 1


INSERT = text(
    "INSERT INTO events (property_id, machine_event_id, type, camera_id, camera_name, occurred_at, received_at, "
    "confidence) VALUES (:p, :m, 'person', :c, 'Front gate', now(), now(), 0.5) RETURNING id")


def while_open(db: Session, request: Any) -> httpx.Response:
    """Sends the request while `db` has an open transaction it must wait for, then commits that."""
    results: list[httpx.Response] = []
    thread = threading.Thread(target=lambda: results.append(request()))
    thread.start()
    waiting = 0
    try:
        deadline = time.monotonic() + 10
        while not waiting and time.monotonic() < deadline:
            with get_engine().connect() as conn:
                waiting = conn.execute(text("SELECT count(*) FROM pg_stat_activity WHERE datname = "
                                            "current_database() AND wait_event_type = 'Lock'")).scalar_one()
            time.sleep(0.05)
    finally:
        db.commit()
        thread.join(15)
    assert waiting == 1
    return results[0]


def test_the_same_event_twice_at_the_same_moment(client: TestClient, home: dict[str, Any], cam: dict[str, Any],
                                                 machine: Headers, db: Session) -> None:
    """The other request has saved it but not committed, so the first check cannot see it."""
    event = body(cam["id"])
    number = db.execute(INSERT, {"p": home["id"], "m": event["event_id"], "c": cam["id"]}).scalar_one()
    res = while_open(db, lambda: client.post(f"{API}/machine/events", headers=machine, json=event))
    assert (res.status_code, res.json()) == (200, {"id": f"EVT-{number}", "duplicate": True})
    assert count(db) == 1


def test_event_numbers_come_from_a_sequence(client: TestClient, home: dict[str, Any], cam: dict[str, Any],
                                            machine: Headers, db: Session) -> None:
    """Another event is being saved right now. "Last number + 1" would give both the same number."""
    number = db.execute(INSERT, {"p": home["id"], "m": uuid.uuid4(), "c": cam["id"]}).scalar_one()
    assert saved(client, machine, cam["id"]) == f"EVT-{number + 1}"
    db.commit()
    assert count(db) == 2


def test_ten_events_at_once_get_ten_numbers(client: TestClient, cam: dict[str, Any], machine: Headers,
                                            db: Session) -> None:
    answers: list[httpx.Response] = []
    barrier = threading.Barrier(10)

    def go() -> None:
        barrier.wait()
        answers.append(send(client, machine, cam["id"]))

    threads = [threading.Thread(target=go) for _ in range(10)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(30)
    assert [a.status_code for a in answers] == [201] * 10
    assert len({a.json()["id"] for a in answers}) == 10 and count(db) == 10


@pytest.mark.parametrize(("what", "code"), [("camera", (404, "CAMERA_NOT_FOUND")), ("zone", (422, "ZONE_NOT_FOUND")),
                                            ("evidence", (422, "EVIDENCE_NOT_FOUND"))])
def test_something_is_deleted_while_the_event_is_saved(client: TestClient, cam: dict[str, Any], machine: Headers,
                                                       zones: dict[str, str], supabase: FakeSupabase, db: Session,
                                                       what: str, code: tuple[int, str]) -> None:
    snap = upload(client, machine, supabase, cam["id"])
    delete, row = {
        "camera": ("DELETE FROM cameras WHERE id = :i", cam["id"]),
        "zone": ("DELETE FROM zones WHERE id = :i", zones["restricted"]),
        "evidence": ("DELETE FROM evidence_files WHERE id = :i", snap["evidence_id"]),
    }[what]
    db.execute(text(delete), {"i": row})  # not committed yet
    res = while_open(db, lambda: send(client, machine, cam["id"], type="zone_entry", zone_id=zones["restricted"],
                                      evidence_id=snap["evidence_id"]))
    assert answer(res) == code
    assert count(db) == 0


# --- Rejected events: each has its own code, and nothing is saved ------------


def test_another_propertys_machine(client: TestClient, owner: Headers, cam: dict[str, Any], db: Session,
                                   capsys: pytest.CaptureFixture[str], other_homeowner: Account) -> None:
    second_home = make_property(client, owner, "Second home")  # even one of the same Homeowner
    theirs = make_property(client, login(client, other_homeowner))
    for prop in (second_home, theirs):
        res = send(client, machine_token(capsys, prop["id"]), cam["id"])
        assert answer(res) == (404, "CAMERA_NOT_FOUND")
    assert answer(send(client, {"Authorization": "Bearer nope"}, cam["id"])) == (401, "UNAUTHORIZED")
    assert answer(send(client, owner, cam["id"])) == (401, "UNAUTHORIZED")  # a Homeowner is not a machine
    assert count(db) == 0


def test_the_same_event_id_at_two_properties(client: TestClient, owner: Headers, cam: dict[str, Any],
                                             machine: Headers, capsys: pytest.CaptureFixture[str]) -> None:
    other = make_property(client, owner, "Second home")
    other_cam = make_camera(client, owner, other["id"])
    same = str(uuid.uuid4())
    first = saved(client, machine, cam["id"], event_id=same)
    assert saved(client, machine_token(capsys, other["id"]), other_cam["id"], event_id=same) != first


def test_privacy_mode(client: TestClient, owner: Headers, cam: dict[str, Any], machine: Headers, db: Session) -> None:
    client.post(f"{API}/cameras/{cam['id']}/privacy", headers=owner, json={"enabled": True})
    assert answer(send(client, machine, cam["id"])) == (409, "PRIVACY_MODE")
    assert count(db) == 0


@pytest.mark.parametrize(("switch", "types"), [
    ("unauthorized_entry", ["zone_entry", "line_crossing"]),
    ("suspicious_activity", ["loitering", "face_obscured"]),
    ("fire_smoke", ["fire_smoke"]),
    ("person_tracking", ["person", "zone_entry", "line_crossing", "loitering", "face_obscured"]),
])
def test_ai_feature_off(client: TestClient, owner: Headers, cam: dict[str, Any], machine: Headers,
                        zones: dict[str, str], switch: str, types: list[str]) -> None:
    allow_face_obscured(client, owner, cam["id"])
    features = {**cam["ai_features"], switch: False}
    if switch == "person_tracking":
        features.update(unauthorized_entry=False, suspicious_activity=False)
    res = client.put(f"{API}/cameras/{cam['id']}/ai-features", headers=owner, json=features)
    assert res.status_code == 200, res.text
    extra = {"zone_entry": {"zone_id": zones["restricted"]}, "line_crossing": {"zone_id": zones["line"]},
             "loitering": {"zone_id": zones["loitering"], "loitering_seconds": 61}}
    every = ["person", "zone_entry", "line_crossing", "loitering", "face_obscured", "fire_smoke"]
    results = {t: send(client, machine, cam["id"], type=t, **extra.get(t, {})) for t in every}
    assert [t for t in every if results[t].status_code != 201] == types
    assert all(answer(results[t]) == (409, "FEATURE_OFF") for t in types)


def test_face_obscured_needs_its_own_setting(client: TestClient, owner: Headers, cam: dict[str, Any],
                                             machine: Headers) -> None:
    assert answer(send(client, machine, cam["id"], type="face_obscured")) == (409, "FEATURE_OFF")  # off by default
    allow_face_obscured(client, owner, cam["id"])
    saved(client, machine, cam["id"], type="face_obscured")


def test_event_times(client: TestClient, owner: Headers, admin: Account, cam: dict[str, Any],
                     machine: Headers) -> None:
    client.patch(f"{API}/admin/settings", headers=login(client, admin), json={"retention_days": 7})
    now = clock.now()

    def at(delta: timedelta) -> httpx.Response:
        return send(client, machine, cam["id"], occurred_at=(now + delta).isoformat())

    assert answer(at(timedelta(minutes=6))) == (422, "EVENT_IN_FUTURE")
    assert answer(at(timedelta(days=-7, minutes=-1))) == (422, "EVENT_TOO_OLD")
    assert at(timedelta(minutes=4)).status_code == 201
    # Sent late, after the internet was down: saved with its real time.
    late = at(timedelta(days=-6, hours=-23))
    assert late.status_code == 201
    got = client.get(f"{API}/events/{late.json()['id']}", headers=owner).json()
    assert got["occurred_at"] == clock.iso(now - timedelta(days=6, hours=23))
    # The same moment written in another time zone; without a time zone the time is not clear.
    karachi = now.astimezone(timezone(timedelta(hours=5))).isoformat()
    event_id = saved(client, machine, cam["id"], occurred_at=karachi)
    assert client.get(f"{API}/events/{event_id}", headers=owner).json()["occurred_at"] == clock.iso(now)
    assert "occurred_at" in fields(send(client, machine, cam["id"], occurred_at="2026-12-30T01:30:00"))


@pytest.mark.parametrize(("event_type", "right"), [("zone_entry", "restricted"), ("line_crossing", "line"),
                                                   ("loitering", "loitering"), ("person", None),
                                                   ("face_obscured", None), ("fire_smoke", None)])
def test_the_zone_must_match_the_event_type(client: TestClient, owner: Headers, cam: dict[str, Any], machine: Headers,
                                            zones: dict[str, str], db: Session, event_type: str,
                                            right: str | None) -> None:
    allow_face_obscured(client, owner, cam["id"])
    extra = {"loitering_seconds": 90} if event_type == "loitering" else {}
    for kind, zone_id in zones.items():
        res = send(client, machine, cam["id"], type=event_type, zone_id=zone_id, **extra)
        if kind == right:
            assert res.status_code == 201, res.text
        else:
            assert answer(res) == (422, "ZONE_MISMATCH"), kind
    if right:
        assert "zone_id" in fields(send(client, machine, cam["id"], type=event_type, **extra))
    assert count(db) == (1 if right else 0)


def test_zone_and_evidence_of_another_camera(client: TestClient, owner: Headers, home: dict[str, Any],
                                             cam: dict[str, Any], machine: Headers, supabase: FakeSupabase,
                                             db: Session) -> None:
    back = make_camera(client, owner, home["id"], "Backyard", "rtsp://192.168.1.21/s1")
    zone = add_zone(client, owner, back["id"])
    file = upload(client, machine, supabase, back["id"])
    for wrong in (zone["id"], str(uuid.uuid4()), "nope"):
        assert answer(send(client, machine, cam["id"], type="zone_entry", zone_id=wrong)) == (422, "ZONE_NOT_FOUND")
    for wrong in (file["evidence_id"], str(uuid.uuid4()), "nope"):
        assert answer(send(client, machine, cam["id"], evidence_id=wrong)) == (422, "EVIDENCE_NOT_FOUND")
    assert count(db) == 0


def test_invalid_fields(client: TestClient, cam: dict[str, Any], machine: Headers, zones: dict[str, str],
                        supabase: FakeSupabase, db: Session) -> None:
    snap = upload(client, machine, supabase, cam["id"])["evidence_id"]
    clip = upload(client, machine, supabase, cam["id"], "clip")["evidence_id"]
    for field, changes in [
        ("event_id", {"event_id": "42"}), ("type", {"type": "theft"}), ("confidence", {"confidence": 1.2}),
        ("confidence", {"confidence": -0.1}), ("loitering_seconds", {"loitering_seconds": 70}),
        ("loitering_seconds", {"type": "loitering", "zone_id": zones["loitering"]}),
        ("loitering_seconds", {"type": "loitering", "zone_id": zones["loitering"], "loitering_seconds": 59}),
        ("clip_seconds", {"evidence_id": clip}), ("clip_seconds", {"evidence_id": snap, "clip_seconds": 5}),
        ("clip_seconds", {"clip_seconds": 5}), ("rtsp_url", {"rtsp_url": "x"}),
    ]:
        assert field in fields(send(client, machine, cam["id"], **changes)), changes
    assert count(db) == 0


def test_a_server_problem_asks_for_a_retry(client: TestClient, cam: dict[str, Any], machine: Headers, db: Session,
                                           monkeypatch: pytest.MonkeyPatch) -> None:
    event = body(cam["id"])

    def broken(*_: Any) -> None:
        raise OperationalError("SELECT 1", {}, Exception("connection lost"))

    with monkeypatch.context() as m:
        m.setattr("app.routers.machine.save_event", broken)
        assert answer(client.post(f"{API}/machine/events", headers=machine, json=event)) == (503, "SERVER_ERROR")
    assert client.post(f"{API}/machine/events", headers=machine, json=event).status_code == 201
    assert count(db) == 1


# --- Evidence -----------------------------------------------------------------


def test_evidence_that_was_never_uploaded(client: TestClient, owner: Headers, cam: dict[str, Any], machine: Headers,
                                          supabase: FakeSupabase) -> None:
    item = upload(client, machine, supabase, cam["id"])
    supabase.objects.clear()
    event_id = saved(client, machine, cam["id"], evidence_id=item["evidence_id"])
    got = client.get(f"{API}/events/{event_id}", headers=owner)
    assert got.status_code == 200 and got.json()["media"]["evidence_id"] == item["evidence_id"]
    # The page shows "not available" for a 404, and "try again" for a 503.
    url = f"{API}/evidence/{item['evidence_id']}/view-url"
    assert client.get(url, headers=owner).status_code == 404
    supabase.down = True
    assert client.get(url, headers=owner).status_code == 503


def test_the_event_stays_after_its_evidence_is_deleted(client: TestClient, homeowner: Account, cam: dict[str, Any],
                                                       machine: Headers, supabase: FakeSupabase, db: Session) -> None:
    """A late event: its evidence is deleted by the time it happened, not by the time it was uploaded."""
    item = upload(client, machine, supabase, cam["id"], "clip")
    late = (clock.now() - timedelta(days=29)).isoformat()
    event_id = saved(client, machine, cam["id"], evidence_id=item["evidence_id"], clip_seconds=8, occurred_at=late)
    assert retention_cleanup(db, supabase).files_deleted == 0
    clock.advance(timedelta(days=2))
    assert retention_cleanup(db, supabase).files_deleted == 1
    got = client.get(f"{API}/events/{event_id}", headers=login(client, homeowner)).json()  # the session ended
    assert got["media"] == {"kind": "clip", "seconds": 8, "evidence_id": None}


def test_events_stay_after_their_camera_and_zone_are_gone(client: TestClient, owner: Headers, cam: dict[str, Any],
                                                          machine: Headers, zones: dict[str, str],
                                                          supabase: FakeSupabase) -> None:
    item = upload(client, machine, supabase, cam["id"])
    event_id = saved(client, machine, cam["id"], type="zone_entry", zone_id=zones["restricted"],
                     evidence_id=item["evidence_id"])
    url = f"{API}/events/{event_id}"
    square = [[0.1, 0.1], [0.4, 0.1], [0.4, 0.4]]
    client.put(f"{API}/zones/{zones['restricted']}", headers=owner,
               json={"name": "New name", "kind": "restricted", "points": square, "direction": None})
    got = client.get(url, headers=owner).json()
    assert (got["zone_id"], got["zone_name"]) == (zones["restricted"], "Restricted")
    client.delete(f"{API}/zones/{zones['restricted']}", headers=owner)
    got = client.get(url, headers=owner).json()
    assert (got["zone_id"], got["zone_name"], got["camera_id"]) == (None, "Restricted", cam["id"])
    assert client.delete(f"{API}/cameras/{cam['id']}", headers=owner).status_code == 204
    got = client.get(url, headers=owner).json()
    assert (got["camera_id"], got["camera_name"]) == (None, "Front gate")
    assert got["media"] == {"kind": "snapshot", "evidence_id": None} and supabase.objects == set()
    assert listed(client, owner) == [event_id]


# --- The Homeowner's list, detail and review ----------------------------------


def test_filters_sorting_and_pages(client: TestClient, owner: Headers, home: dict[str, Any], cam: dict[str, Any],
                                   machine: Headers, zones: dict[str, str]) -> None:
    back = make_camera(client, owner, home["id"], "Backyard", "rtsp://192.168.1.21/s1")
    now = clock.now().replace(microsecond=0)

    def at(hours: int) -> str:
        return (now - timedelta(hours=hours)).isoformat()

    a = saved(client, machine, cam["id"], occurred_at=at(4), confidence=0.6)
    b = saved(client, machine, cam["id"], type="zone_entry", zone_id=zones["restricted"], occurred_at=at(3),
              confidence=0.9)
    c = saved(client, machine, back["id"], type="fire_smoke", occurred_at=at(2), confidence=0.7)
    d = saved(client, machine, back["id"], occurred_at=at(1), confidence=0.6)  # saved in time order...
    e = saved(client, machine, cam["id"], occurred_at=at(5), confidence=0.6)  # ...except this late one
    assert listed(client, owner) == [d, c, b, a, e]
    assert listed(client, owner, sort="oldest") == [e, a, b, c, d]
    assert listed(client, owner, sort="confidence") == [b, c, d, a, e]
    assert listed(client, owner, type="person") == [d, a, e]
    assert listed(client, owner, camera_id=back["id"]) == [d, c]
    assert listed(client, owner, zone_id=zones["restricted"]) == [b]
    assert listed(client, owner, **{"from": at(4), "to": at(2)}) == [b, a]  # "from" counts, "to" does not
    client.post(f"{API}/events/{c}/review", headers=owner, json={"status": "confirmed"})
    assert listed(client, owner, reviewed="yes") == [c]
    assert listed(client, owner, reviewed="no", camera_id=back["id"]) == [d]
    page = client.get(f"{API}/events", headers=owner, params={"page": 2, "page_size": 2}).json()
    assert [x["id"] for x in page["items"]] == [b, a]
    assert (page["total"], page["page"], page["page_size"]) == (5, 2, 2)
    assert listed(client, owner, page=9) == []
    for bad in ({"type": "theft"}, {"page_size": 101}, {"page": 0}, {"sort": "x"}, {"from": "2026-12-30T00:00:00"}):
        assert client.get(f"{API}/events", headers=owner, params=bad).status_code == 422, bad


def test_events_with_the_same_time_are_on_one_page_only(client: TestClient, owner: Headers, cam: dict[str, Any],
                                                        machine: Headers) -> None:
    at = clock.iso(clock.now())
    ids = {saved(client, machine, cam["id"], occurred_at=at) for _ in range(5)}
    for sort in ("newest", "oldest", "confidence"):
        pages = [listed(client, owner, sort=sort, page=p, page_size=2) for p in (1, 2, 3)]
        assert {i for p in pages for i in p} == ids


def test_another_homeowner_gets_nothing(client: TestClient, cam: dict[str, Any], machine: Headers, owner: Headers,
                                        zones: dict[str, str], admin: Account, other_homeowner: Account) -> None:
    event_id = saved(client, machine, cam["id"])
    theirs = login(client, other_homeowner)
    assert client.get(f"{API}/events", headers=theirs).json()["total"] == 0
    for res in (client.get(f"{API}/events/{event_id}", headers=theirs),
                client.post(f"{API}/events/{event_id}/review", headers=theirs, json={"status": "confirmed"}),
                client.get(f"{API}/events", headers=theirs, params={"camera_id": cam["id"]}),
                client.get(f"{API}/events", headers=theirs, params={"zone_id": zones["line"]})):
        assert answer(res) == (404, "NOT_FOUND")
    for unknown in ("EVT-999999", "EVT-0", "EVT-9999999999999999999999", "1001", "evt-1001", "x"):
        assert client.get(f"{API}/events/{unknown}", headers=owner).status_code == 404
    assert client.get(f"{API}/events", headers=login(client, admin)).status_code == 403
    assert client.get(f"{API}/events", headers=machine).status_code == 401
    assert client.get(f"{API}/events").status_code == 401
    assert client.get(f"{API}/events/{event_id}", headers=owner).json()["review"]["status"] == "unreviewed"


def test_review(client: TestClient, owner: Headers, cam: dict[str, Any], machine: Headers) -> None:
    url = f"{API}/events/{saved(client, machine, cam['id'], type='fire_smoke')}/review"

    def review(**data: Any) -> httpx.Response:
        return client.post(url, headers=owner, json=data)

    assert fields(review(status="maybe")) == {"status": "Choose confirm or false alarm."}
    assert fields(review(status="false_alarm")) == {"reason": "Choose a reason."}
    assert fields(review(status="false_alarm", reason="Animal")) == {"reason": "Choose a reason."}  # not for fire
    assert fields(review(status="confirmed", note="x" * 501)) == {"note": "Use 500 characters or fewer."}
    done = review(status="false_alarm", reason="Steam or fog", note="  Kettle ").json()["review"]
    assert (done["status"], done["reason"], done["note"]) == ("false_alarm", "Steam or fog", "Kettle")
    assert done["reviewed_at"] is not None
    changed = review(status="confirmed", reason="Steam or fog").json()["review"]
    assert (changed["status"], changed["reason"], changed["note"]) == ("confirmed", None, None)


@pytest.mark.parametrize("change", [
    "type = 'theft'", "confidence = 1.5", "zone_name = 'Porch'", "loitering_seconds = 90", "clip_seconds = 4",
    "evidence_kind = 'clip'", "review_status = 'confirmed'", "review_reason = 'Other'",
    "type = 'loitering', zone_name = 'Porch', loitering_seconds = 10", "camera_name = NULL"])
def test_database_rules_for_events(client: TestClient, cam: dict[str, Any], machine: Headers, db: Session,
                                   change: str) -> None:
    saved(client, machine, cam["id"])
    with pytest.raises(IntegrityError):
        db.execute(text(f"UPDATE events SET {change}"))  # noqa: S608 - fixed text from the list above
    db.rollback()


# --- The simulator ------------------------------------------------------------


@pytest.fixture
def machine_api(client: TestClient, machine: Headers, supabase: FakeSupabase,
                monkeypatch: pytest.MonkeyPatch) -> TestClient:
    """The simulator talks to the real routes; its picture upload ends in the fake Storage."""

    def put(url: str, **_: Any) -> httpx.Response:
        supabase.objects.add(unquote(urlsplit(url).path).split("/evidence/", 1)[1])
        return httpx.Response(200, request=httpx.Request("PUT", url))

    monkeypatch.setattr(simulator.httpx, "put", put)
    return TestClient(app, base_url=f"http://localhost:8000{API}", headers=machine)


def test_simulator_sends_every_event_type(machine_api: TestClient, client: TestClient, owner: Headers,
                                          cam: dict[str, Any], zones: dict[str, str], supabase: FakeSupabase) -> None:
    allow_face_obscured(client, owner, cam["id"])
    assert simulator.send_events(machine_api, cam["id"], minutes_ago=90) == 0
    items = client.get(f"{API}/events", headers=owner).json()["items"]
    assert {e["type"] for e in items} == set(simulator.EVENTS) and len(items) == 6
    assert all(e["simulated"] and e["media"]["kind"] == "snapshot" for e in items)
    newest = datetime.fromisoformat(items[0]["occurred_at"])
    assert timedelta(minutes=89) < datetime.now(UTC) - newest < timedelta(minutes=92)
    assert len(supabase.objects) == 6


def test_simulator_skips_what_the_camera_does_not_allow(machine_api: TestClient, client: TestClient, owner: Headers,
                                                        cam: dict[str, Any],
                                                        capsys: pytest.CaptureFixture[str]) -> None:
    assert simulator.send_events(machine_api, cam["id"], minutes_ago=0) == 0  # no zones; face obscured is off
    assert {e["type"] for e in client.get(f"{API}/events", headers=owner).json()["items"]} == {"person", "fire_smoke"}
    assert capsys.readouterr().out.count("skipped") == 4
    assert simulator.send_events(machine_api, "nope", minutes_ago=0) == 1


def test_simulator_retries_and_drops(cam: dict[str, Any], machine_api: TestClient, db: Session) -> None:
    event = body(cam["id"])
    answers: list[Any] = [httpx.ConnectError("offline"), 503, 401, "real"]
    seen: list[str] = []

    class Flaky:
        def post(self, url: str, json: dict[str, Any]) -> httpx.Response:
            seen.append(json["event_id"])
            step = answers.pop(0)
            if isinstance(step, Exception):
                raise step
            return httpx.Response(step, text="<html>") if step != "real" else machine_api.post(url, json=json)

    assert simulator.send_event(Flaky(), event, attempts=4, wait=0).startswith("saved as EVT-")  # type: ignore[arg-type]
    assert seen == [event["event_id"]] * 4
    assert simulator.send_event(machine_api, event, wait=0).startswith("already saved as EVT-")
    late = body(cam["id"], occurred_at="2020-01-01T00:00:00Z")
    assert simulator.send_event(machine_api, late, wait=0) == "rejected (EVENT_TOO_OLD), dropped"
    assert count(db) == 1
