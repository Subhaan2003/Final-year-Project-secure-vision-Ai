"""In-app notifications, their settings and the alert cooldown (phase 2, part 2)."""

import threading
import uuid
from datetime import timedelta
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session

from app import clock
from app.main import app
from app.notifications import EVENT_LABELS
from app.routers import machine as machine_router
from tests.conftest import API, Account, login, make_camera, make_property
from tests.test_cameras import machine_token
from tests.test_events import INSERT, answer, body, count, saved, send, while_open
from tests.test_events import cam as cam
from tests.test_events import home as home
from tests.test_events import machine as machine
from tests.test_events import owner as owner
from tests.test_events import zones as zones
from tests.test_zones import Headers, fields

URL = f"{API}/notifications"
SETTINGS = f"{API}/notification-settings"
ALL_ON = dict.fromkeys(EVENT_LABELS, True)


@pytest.fixture
def other(client: TestClient, other_homeowner: Account) -> Headers:
    return login(client, other_homeowner)


def alerts(client: TestClient, owner: Headers, **params: Any) -> dict[str, Any]:
    res = client.get(URL, headers=owner, params=params)
    assert res.status_code == 200, res.text
    return dict(res.json())


def about(client: TestClient, owner: Headers) -> list[str]:
    """The events that made an alert, newest alert first."""
    return [n["event_id"] for n in alerts(client, owner, page_size=100)["items"]]


def save(client: TestClient, owner: Headers, by_camera: dict[str, Any] | None = None, **types: Any) -> httpx.Response:
    return client.put(SETTINGS, headers=owner, json={"by_type": {**ALL_ON, **types}, "by_camera": by_camera or {}})


# --- The alert is made together with the event --------------------------------


def test_an_event_makes_an_alert_without_any_settings(client: TestClient, owner: Headers, cam: dict[str, Any],
                                                      machine: Headers) -> None:
    event = saved(client, machine, cam["id"])
    got = alerts(client, owner)
    assert (got["total"], got["unread"], got["page"], got["page_size"]) == (1, 1, 1, 20)
    [n] = got["items"]
    assert (n["event_id"], n["event_type"], n["camera_name"]) == (event, "person", "Front gate")
    assert (n["title"], n["read"], n["simulated"]) == ("Potential person at Front gate", False, False)


def test_alerts_of_simulated_events_say_so(client: TestClient, owner: Headers, cam: dict[str, Any],
                                           machine: Headers) -> None:
    saved(client, machine, cam["id"], simulated=True)
    assert alerts(client, owner)["items"][0]["simulated"] is True


def test_a_retry_never_makes_a_second_alert(client: TestClient, owner: Headers, cam: dict[str, Any], machine: Headers,
                                            db: Session) -> None:
    event = body(cam["id"])
    first = client.post(f"{API}/machine/events", headers=machine, json=event)
    clock.advance(timedelta(minutes=10))  # the cooldown is over, so it is not what stops the second alert
    again = client.post(f"{API}/machine/events", headers=machine, json=event)
    assert (first.status_code, again.status_code) == (201, 200)
    assert about(client, owner) == [first.json()["id"]]
    with pytest.raises(IntegrityError):  # the database refuses it too
        db.execute(text("INSERT INTO notifications (id, user_id, event_id, created_at) "
                        "SELECT gen_random_uuid(), user_id, event_id, now() FROM notifications"))


def test_the_same_event_twice_at_the_same_moment(client: TestClient, owner: Headers, home: dict[str, Any],
                                                 cam: dict[str, Any], machine: Headers, db: Session) -> None:
    """The other request saved it (and decided about its alert) just now: this one must not add an alert."""
    event = body(cam["id"])
    db.execute(INSERT, {"p": home["id"], "m": event["event_id"], "c": cam["id"]})
    res = while_open(db, lambda: client.post(f"{API}/machine/events", headers=machine, json=event))
    assert res.json()["duplicate"] is True and about(client, owner) == []


def test_event_and_alert_are_saved_together_or_not_at_all(client: TestClient, owner: Headers, cam: dict[str, Any],
                                                          machine: Headers, db: Session,
                                                          monkeypatch: pytest.MonkeyPatch) -> None:
    """If the alert cannot be saved, the event is not saved either, and the machine's retry brings both."""
    def broken(*_: Any) -> None:
        raise OperationalError("insert", {}, Exception("connection lost"))

    event = body(cam["id"])
    quiet = TestClient(app, base_url="http://localhost:8000", raise_server_exceptions=False)
    with monkeypatch.context() as m:
        m.setattr(machine_router, "alert_about", broken)
        res = quiet.post(f"{API}/machine/events", headers=machine, json=event)
    assert answer(res) == (503, "SERVER_ERROR") and count(db) == 0
    assert client.post(f"{API}/machine/events", headers=machine, json=event).status_code == 201
    assert count(db) == 1 and len(about(client, owner)) == 1


def test_a_rejected_event_makes_no_alert(client: TestClient, owner: Headers, cam: dict[str, Any],
                                         machine: Headers) -> None:
    client.post(f"{API}/cameras/{cam['id']}/privacy", headers=owner, json={"enabled": True})
    assert answer(send(client, machine, cam["id"])) == (409, "PRIVACY_MODE")
    assert alerts(client, owner)["total"] == 0


# --- Cooldown ---------------------------------------------------------------


def test_cooldown_per_camera_and_event_type(client: TestClient, owner: Headers, home: dict[str, Any],
                                            cam: dict[str, Any], machine: Headers, db: Session) -> None:
    second = make_camera(client, owner, home["id"], "Backyard", "rtsp://192.168.1.21/s1")
    a = saved(client, machine, cam["id"])
    saved(client, machine, cam["id"])  # same camera and type: no alert
    b = saved(client, machine, cam["id"], type="fire_smoke")
    c = saved(client, machine, second["id"])
    assert about(client, owner) == [c, b, a]
    assert count(db) == 4  # the event is always saved
    clock.advance(timedelta(minutes=4, seconds=50))
    saved(client, machine, cam["id"])
    assert about(client, owner) == [c, b, a]
    clock.advance(timedelta(seconds=15))
    d = saved(client, machine, cam["id"])  # 5 minutes after the last ALERT, not after the last event
    assert about(client, owner) == [d, c, b, a]


def test_the_administrator_sets_the_cooldown(client: TestClient, owner: Headers, admin: Account, cam: dict[str, Any],
                                             machine: Headers) -> None:
    res = client.patch(f"{API}/admin/settings", headers=login(client, admin), json={"alert_cooldown_minutes": 1})
    assert res.status_code == 200, res.text
    assert client.get(SETTINGS, headers=owner).json()["cooldown_minutes"] == 1
    saved(client, machine, cam["id"])
    clock.advance(timedelta(seconds=62))
    saved(client, machine, cam["id"])
    assert alerts(client, owner)["total"] == 2


def test_a_backlog_after_an_internet_failure_is_one_alert(client: TestClient, owner: Headers, cam: dict[str, Any],
                                                          machine: Headers, db: Session) -> None:
    """Twelve events, an hour apart, all arrive now. The alert shows when its event really happened."""
    times = [clock.iso(clock.now() - timedelta(hours=h)) for h in range(12, 0, -1)]
    first, *_ = [saved(client, machine, cam["id"], occurred_at=t) for t in times]
    [n] = alerts(client, owner)["items"]
    assert count(db) == 12
    assert (n["event_id"], n["occurred_at"]) == (first, times[0])
    assert n["created_at"] > str(times[-1])  # when it arrived


def test_ten_events_at_once_make_one_alert(client: TestClient, owner: Headers, home: dict[str, Any],
                                           cam: dict[str, Any], db: Session,
                                           capsys: pytest.CaptureFixture[str]) -> None:
    """From ten machines of this property, because the requests of one machine wait for each other."""
    machines = [machine_token(capsys, home["id"]) for _ in range(10)]
    answers: list[int] = []
    barrier = threading.Barrier(10)

    def go(headers: Headers) -> None:
        barrier.wait()
        answers.append(send(client, headers, cam["id"]).status_code)

    threads = [threading.Thread(target=go, args=(m,)) for m in machines]
    for t in threads:
        t.start()
    for t in threads:
        t.join(30)
    assert answers == [201] * 10 and count(db) == 10
    assert alerts(client, owner)["total"] == 1


def test_an_alert_that_is_being_saved_starts_the_cooldown(client: TestClient, owner: Headers, cam: dict[str, Any],
                                                          machine: Headers, db: Session) -> None:
    """The other request has not committed yet: this one waits for it instead of also sending an alert."""
    db.execute(text("INSERT INTO alert_cooldowns (camera_id, event_type, last_alert_at) VALUES (:c, 'person', :t)"),
               {"c": cam["id"], "t": clock.now()})
    assert while_open(db, lambda: send(client, machine, cam["id"])).status_code == 201
    assert count(db) == 1 and alerts(client, owner)["total"] == 0


# --- Settings ---------------------------------------------------------------


def test_everything_is_on_without_saved_settings(client: TestClient, owner: Headers) -> None:
    assert client.get(SETTINGS, headers=owner).json() == {"by_type": ALL_ON, "by_camera": {}, "cooldown_minutes": 5}


def test_types_and_cameras_that_are_off(client: TestClient, owner: Headers, home: dict[str, Any], cam: dict[str, Any],
                                        machine: Headers, db: Session) -> None:
    quiet = make_camera(client, owner, home["id"], "Backyard", "rtsp://192.168.1.21/s1")
    res = save(client, owner, {quiet["id"]: False, cam["id"]: True}, person=False)
    assert res.status_code == 200
    assert res.json() == {"by_type": {**ALL_ON, "person": False}, "by_camera": {quiet["id"]: False, cam["id"]: True},
                          "cooldown_minutes": 5}
    assert client.get(SETTINGS, headers=owner).json() == res.json()
    saved(client, machine, cam["id"])
    saved(client, machine, quiet["id"], type="fire_smoke")
    fire = saved(client, machine, cam["id"], type="fire_smoke")
    assert about(client, owner) == [fire] and count(db) == 3
    # A switched-off alert did not start a cooldown, so turning it on works at once.
    save(client, owner)
    person = saved(client, machine, cam["id"])
    assert about(client, owner) == [person, fire]


def test_settings_after_a_camera_is_removed(client: TestClient, owner: Headers, cam: dict[str, Any]) -> None:
    """The removed camera is left out, so the page can still save what it got."""
    save(client, owner, {cam["id"]: False}, loitering=False)
    client.delete(f"{API}/cameras/{cam['id']}", headers=owner)
    got = client.get(SETTINGS, headers=owner).json()
    assert got["by_camera"] == {} and got["by_type"]["loitering"] is False
    assert client.put(SETTINGS, headers=owner, json={k: got[k] for k in ("by_type", "by_camera")}).status_code == 200


def test_invalid_settings(client: TestClient, owner: Headers, other: Headers, cam: dict[str, Any], db: Session) -> None:
    wrong = {"settings": "Some settings are invalid."}
    assert fields(save(client, other, {cam["id"]: False})) == wrong  # somebody else's camera
    assert fields(save(client, owner, {str(uuid.uuid4()): False})) == wrong
    missing = client.put(SETTINGS, headers=owner, json={"by_type": {"person": True}, "by_camera": {}})
    assert fields(missing) == wrong
    assert save(client, owner, person="yes").status_code == 422
    assert save(client, owner, theft=True).status_code == 422
    assert db.execute(text("SELECT count(*) FROM notification_settings")).scalar_one() == 0


# --- Read, unread and access --------------------------------------------------


def test_read_and_unread(client: TestClient, owner: Headers, cam: dict[str, Any], machine: Headers) -> None:
    ids = [saved(client, machine, cam["id"])]
    for _ in range(2):
        clock.advance(timedelta(minutes=5))
        ids.append(saved(client, machine, cam["id"]))
        saved(client, machine, cam["id"])  # in the cooldown, so without an alert
    got = alerts(client, owner, page_size=2)
    assert [n["event_id"] for n in got["items"]] == [ids[2], ids[1]]
    assert (got["total"], got["unread"]) == (3, 3)
    assert [n["event_id"] for n in alerts(client, owner, page=2, page_size=2)["items"]] == [ids[0]]

    newest = got["items"][0]
    res = client.post(f"{URL}/{newest['id']}/read", headers=owner, json={"read": True})
    assert res.json() == {**newest, "read": True}
    got = alerts(client, owner, unread=True)
    assert ([n["event_id"] for n in got["items"]], got["total"], got["unread"]) == ([ids[1], ids[0]], 2, 2)
    assert alerts(client, owner)["total"] == 3
    client.post(f"{URL}/{newest['id']}/read", headers=owner, json={"read": False})
    assert alerts(client, owner)["unread"] == 3
    assert client.post(f"{URL}/read-all", headers=owner).status_code == 204
    assert (alerts(client, owner)["unread"], alerts(client, owner)["total"]) == (0, 3)


def test_another_homeowner_gets_nothing(client: TestClient, owner: Headers, other: Headers, admin: Account,
                                        cam: dict[str, Any], machine: Headers,
                                        capsys: pytest.CaptureFixture[str]) -> None:
    saved(client, machine, cam["id"])
    [mine] = alerts(client, owner)["items"]
    assert alerts(client, other)["items"] == [] and alerts(client, other)["unread"] == 0
    url = f"{URL}/{mine['id']}/read"
    assert answer(client.post(url, headers=other, json={"read": True})) == (404, "NOT_FOUND")
    assert client.post(f"{URL}/read-all", headers=other).status_code == 204
    assert alerts(client, owner)["unread"] == 1  # only their own were marked
    for unknown in (str(uuid.uuid4()), "x"):
        assert client.post(f"{URL}/{unknown}/read", headers=owner, json={"read": True}).status_code == 404

    # The other Homeowner's own settings and events do not mix with these.
    save(client, other, person=False)
    clock.advance(timedelta(minutes=6))
    saved(client, machine, cam["id"])
    assert alerts(client, owner)["total"] == 2
    save(client, other)
    theirs = make_property(client, other, "Other home")
    their_cam = make_camera(client, other, theirs["id"], "Their gate")
    saved(client, machine_token(capsys, theirs["id"]), their_cam["id"])
    assert [n["camera_name"] for n in alerts(client, other)["items"]] == ["Their gate"]
    assert alerts(client, owner)["total"] == 2

    boss = login(client, admin)
    assert client.get(URL, headers=boss).status_code == client.get(SETTINGS, headers=boss).status_code == 403
    assert client.get(URL).status_code == 401


def test_alerts_stay_after_the_camera_is_removed(client: TestClient, owner: Headers, cam: dict[str, Any],
                                                 machine: Headers) -> None:
    event = saved(client, machine, cam["id"])
    assert client.delete(f"{API}/cameras/{cam['id']}", headers=owner).status_code == 204
    assert [(n["event_id"], n["camera_name"]) for n in alerts(client, owner)["items"]] == [(event, "Front gate")]
