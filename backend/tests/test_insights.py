"""Analytics, the dashboard numbers and evidence retention (phase 2, part 3)."""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app import clock
from app.maintenance import evidence_cleanup
from app.models import Event
from tests.conftest import API, Account, login, make_camera, make_property
from tests.fake_supabase import FakeSupabase
from tests.test_cameras import machine_token
from tests.test_events import cam as cam
from tests.test_events import home as home
from tests.test_events import machine as machine
from tests.test_events import owner as owner
from tests.test_events import saved
from tests.test_evidence import upload
from tests.test_zones import Headers, fields

KARACHI = "Asia/Karachi"


def set_clock(iso: str) -> datetime:
    """The server's time from now on. Sign in after this."""
    at = datetime.fromisoformat(iso)
    clock.advance(at - clock.now())
    return at


def add_event(db: Session, home: dict[str, Any], camera: dict[str, Any], at: str | datetime, **changes: Any) -> Event:
    """Straight into the database, so an event can have any time."""
    when = datetime.fromisoformat(at) if isinstance(at, str) else at
    event = Event(property_id=uuid.UUID(home["id"]), machine_event_id=uuid.uuid4(), camera_id=uuid.UUID(camera["id"]),
                  camera_name=camera["name"], occurred_at=when, received_at=when,
                  **{"type": "person", "confidence": 0.9, **changes})
    db.add(event)
    db.commit()
    return event


def ask(client: TestClient, owner: Headers, zone: str = KARACHI, **params: Any) -> httpx.Response:
    return client.get(f"{API}/analytics", headers=owner, params={"time_zone": zone, **params})


def report(client: TestClient, owner: Headers, zone: str = KARACHI, **params: Any) -> dict[str, Any]:
    res = ask(client, owner, zone, **params)
    assert res.status_code == 200, res.text
    return dict(res.json())


def per_day(a: dict[str, Any]) -> dict[str, int]:
    return {d["date"]: d["total"] for d in a["days"]}


def adds_up(a: dict[str, Any]) -> None:
    assert sum(d["total"] for d in a["days"]) == a["total"]
    assert sum(d["simulated"] for d in a["days"]) == a["simulated"]
    assert sum(a["by_type"].values()) == a["total"]
    assert sum(c["count"] for c in a["by_camera"]) == a["total"]
    assert sum(a["review"].values()) == a["total"]
    for d in a["days"]:
        assert sum(d["by_type"].values()) == d["total"]
    for t, n in a["by_type"].items():
        assert sum(d["by_type"][t] for d in a["days"]) == n


# --- Days ---------------------------------------------------------------------


def test_days_are_days_in_the_time_zone_of_the_browser(client: TestClient, homeowner: Account, db: Session) -> None:
    set_clock("2027-01-10T20:30:00+00:00")  # already 01:30 on the 11th in Karachi
    owner = login(client, homeowner)
    home = make_property(client, owner)
    cam = make_camera(client, owner, home["id"])
    add_event(db, home, cam, "2027-01-10T18:59:59+00:00")  # 23:59:59 on the 10th in Karachi
    add_event(db, home, cam, "2027-01-10T19:00:00+00:00")  # midnight: the 11th
    add_event(db, home, cam, "2027-01-04T18:59:59+00:00")  # the 4th in Karachi: a week and a day ago
    add_event(db, home, cam, "2027-01-04T19:00:00+00:00")  # the first moment of the first day

    karachi = report(client, owner)
    assert per_day(karachi) == {"2027-01-05": 1, "2027-01-06": 0, "2027-01-07": 0, "2027-01-08": 0,
                                "2027-01-09": 0, "2027-01-10": 1, "2027-01-11": 1}
    assert (karachi["from"], karachi["to"], karachi["time_zone"]) == (
        "2027-01-04T19:00:00.000Z", "2027-01-11T19:00:00.000Z", KARACHI)
    assert per_day(report(client, owner, "UTC")) == {
        "2027-01-04": 2, "2027-01-05": 0, "2027-01-06": 0, "2027-01-07": 0, "2027-01-08": 0, "2027-01-09": 0,
        "2027-01-10": 2}
    # West of UTC it is still the 10th.
    assert list(per_day(report(client, owner, "America/New_York")))[-1] == "2027-01-10"
    month = report(client, owner, days=30)
    assert len(month["days"]) == 30 and month["total"] == 4 and month["days"][0]["date"] == "2026-12-13"


def test_days_with_a_clock_change(client: TestClient, homeowner: Account, db: Session) -> None:
    set_clock("2027-03-16T15:00:00+00:00")
    owner = login(client, homeowner)
    home = make_property(client, owner)
    cam = make_camera(client, owner, home["id"])
    # New York moves its clocks on 14 March 2027, so that day has 23 hours: from 05:00 to 04:00 UTC.
    for at in ("2027-03-14T04:59:59+00:00", "2027-03-14T05:00:00+00:00", "2027-03-15T03:59:59+00:00",
               "2027-03-15T04:00:00+00:00"):
        add_event(db, home, cam, at)
    days = per_day(report(client, owner, "America/New_York"))
    assert (days["2027-03-13"], days["2027-03-14"], days["2027-03-15"]) == (1, 2, 1)


@pytest.mark.parametrize("zone", ["Mars/Base", "", "asia/karachi", "Asia", "../../etc/passwd", "/etc/localtime",
                                  "+05:00", "Asia/Karachi\x00", "'; DROP TABLE events; --"])
def test_an_unknown_time_zone_is_refused(client: TestClient, owner: Headers, zone: str) -> None:
    res = ask(client, owner, zone)
    assert fields(res)["time_zone"] == "Unknown time zone. Use a name like Asia/Karachi."


def test_wrong_questions_are_refused(client: TestClient, owner: Headers) -> None:
    assert "time_zone" in fields(client.get(f"{API}/analytics", headers=owner))
    assert "time_zone" in fields(ask(client, owner, "A" * 65))
    assert "days" in fields(ask(client, owner, days=8))
    # An older name that some browsers still send.
    assert ask(client, owner, "Asia/Calcutta").status_code == 200


def test_without_events_every_day_is_zero(client: TestClient, owner: Headers) -> None:
    a = report(client, owner, days=30)
    assert len(a["days"]) == 30 and a["total"] == 0 and a["simulated"] == 0 and a["by_camera"] == []
    assert all(d["total"] == 0 and set(d["by_type"].values()) == {0} and len(d["by_type"]) == 6 for d in a["days"])
    adds_up(a)


# --- Numbers that agree ---------------------------------------------------------


def test_all_numbers_and_the_events_list_agree(client: TestClient, owner: Headers, home: dict[str, Any],
                                               cam: dict[str, Any], machine: Headers, db: Session) -> None:
    yard = make_camera(client, owner, home["id"], "Backyard", "rtsp://192.168.1.9/yard")
    now = clock.now()
    add_event(db, home, cam, now, simulated=True)
    add_event(db, home, cam, now - timedelta(days=2), type="fire_smoke")
    add_event(db, home, yard, now - timedelta(days=3), type="fire_smoke", simulated=True)
    add_event(db, home, yard, now - timedelta(days=20))
    first = saved(client, machine, cam["id"])
    client.post(f"{API}/events/{first}/review", headers=owner, json={"status": "confirmed"})
    second = saved(client, machine, yard["id"])
    client.post(f"{API}/events/{second}/review", headers=owner, json={"status": "false_alarm", "reason": "Animal"})

    week, month = report(client, owner), report(client, owner, days=30)
    only_yard = report(client, owner, days=30, camera_id=yard["id"])
    for a in (week, month, only_yard):
        adds_up(a)
    assert (week["total"], week["simulated"], month["total"], only_yard["total"]) == (5, 2, 6, 3)
    assert week["review"] == {"confirmed": 1, "false_alarm": 1, "unreviewed": 3}
    assert week["by_type"]["fire_smoke"] == 2
    assert {c["camera_name"]: c["count"] for c in month["by_camera"]} == {"Front gate": 3, "Backyard": 3}
    assert only_yard["by_camera"] == [{"camera_id": yard["id"], "camera_name": "Backyard", "property_name": "Home",
                                       "count": 3}]

    # The events page counts the same for the same time.
    for a, extra in ((week, {}), (month, {}), (only_yard, {"camera_id": yard["id"]})):
        page = client.get(f"{API}/events", headers=owner, params={"from": a["from"], "to": a["to"], **extra}).json()
        assert (page["total"], page["simulated"]) == (a["total"], a["simulated"])


def test_events_of_a_removed_camera_still_count(client: TestClient, owner: Headers, home: dict[str, Any],
                                                cam: dict[str, Any], db: Session) -> None:
    kept = make_camera(client, owner, home["id"], "Side door", "rtsp://192.168.1.9/side")
    for _ in range(2):
        add_event(db, home, cam, clock.now())
    add_event(db, home, kept, clock.now())
    client.patch(f"{API}/cameras/{kept['id']}", headers=owner, json={"name": "Front gate"})
    assert client.delete(f"{API}/cameras/{cam['id']}", headers=owner).status_code == 204
    a = report(client, owner)
    adds_up(a)
    # The other camera now has the same name. It keeps its own line, with its new name.
    assert [(c["camera_id"], c["camera_name"], c["count"]) for c in a["by_camera"]] == [
        (None, "Front gate", 2), (kept["id"], "Front gate", 1)]


# --- Only your own data -----------------------------------------------------------


def test_only_own_events_are_counted(client: TestClient, owner: Headers, home: dict[str, Any], cam: dict[str, Any],
                                     other_homeowner: Account, admin: Account, db: Session) -> None:
    add_event(db, home, cam, clock.now())
    second = make_property(client, owner, "Parents' house")
    add_event(db, second, make_camera(client, owner, second["id"]), clock.now())
    theirs = login(client, other_homeowner)
    assert report(client, theirs)["total"] == 0
    assert client.get(f"{API}/evidence-retention", headers=theirs).json()["total_items"] == 0
    assert ask(client, theirs, camera_id=cam["id"]).status_code == 404
    assert ask(client, owner, camera_id="not-an-id").status_code == 404
    mine = report(client, owner)
    assert {(c["property_name"], c["camera_name"]) for c in mine["by_camera"]} == {
        ("Home", "Front gate"), ("Parents' house", "Front gate")}
    for path in ("/analytics?time_zone=UTC", "/evidence-retention"):
        assert client.get(f"{API}{path}", headers=login(client, admin)).status_code == 403
        assert client.get(f"{API}{path}").status_code == 401


# --- Retention ----------------------------------------------------------------------


def test_retention_numbers_and_delete_dates(client: TestClient, homeowner: Account, admin: Account,
                                            supabase: FakeSupabase, db: Session,
                                            capsys: pytest.CaptureFixture[str]) -> None:
    owner = login(client, homeowner)
    home = make_property(client, owner)
    cam = make_camera(client, owner, home["id"])
    machine = machine_token(capsys, home["id"])
    url = f"{API}/evidence-retention"
    assert client.get(url, headers=owner).json() == {"retention_days": 30, "total_items": 0, "oldest_at": None,
                                                     "expiring_soon": 0}
    now = clock.now()
    ids = []
    for days_ago in (1, 24):
        item = upload(client, machine, supabase, cam["id"])
        ids.append(saved(client, machine, cam["id"], evidence_id=item["evidence_id"],
                         occurred_at=(now - timedelta(days=days_ago)).isoformat()))
    bare = saved(client, machine, cam["id"])
    upload(client, machine, supabase, cam["id"])  # belongs to no event, so the Homeowner cannot see it

    def delete_at(event_id: str) -> str | None:
        value = client.get(f"{API}/events/{event_id}", headers=owner).json()["evidence_delete_at"]
        return str(value) if value else None

    assert client.get(url, headers=owner).json() == {
        "retention_days": 30, "total_items": 2, "oldest_at": clock.iso(now - timedelta(days=24)), "expiring_soon": 1}
    assert delete_at(ids[0]) == clock.iso(now + timedelta(days=29))
    assert delete_at(ids[1]) == clock.iso(now + timedelta(days=6))
    assert delete_at(bare) is None
    listed = client.get(f"{API}/events", headers=owner).json()["items"]
    assert {e["id"]: e["evidence_delete_at"] for e in listed} == {i: delete_at(i) for i in (*ids, bare)}

    # A shorter period changes the dates at once; the cleanup then deletes the file, and the event stays.
    client.patch(f"{API}/admin/settings", headers=login(client, admin), json={"retention_days": 7})
    assert delete_at(ids[1]) == clock.iso(now - timedelta(days=17))
    assert client.get(url, headers=owner).json()["expiring_soon"] == 2
    assert evidence_cleanup(db, supabase).files_deleted == 1
    gone = client.get(f"{API}/events/{ids[1]}", headers=owner).json()
    assert gone["media"] == {"kind": "snapshot", "evidence_id": None} and gone["evidence_delete_at"] is None
    assert client.get(url, headers=owner).json()["total_items"] == 1
    assert report(client, owner, days=30)["total"] == 3


def test_the_first_day_starts_at_local_midnight() -> None:
    from app.analytics import _start_of, parse_time_zone

    # Beirut skips midnight on 28 March 2027: the day starts at 01:00 local time, 22:00 UTC the evening before.
    start = _start_of(datetime(2027, 3, 28).date(), parse_time_zone("Asia/Beirut"))
    assert start == datetime(2027, 3, 27, 22, tzinfo=UTC)
