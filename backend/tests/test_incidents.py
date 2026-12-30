"""Incidents: create, status, escalate, reopen, notes and history (phase 2, part 2)."""

import threading
import time
from collections.abc import Callable
from datetime import timedelta
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import clock
from app.db import get_engine
from tests.conftest import API, Account, login
from tests.test_events import answer, saved, while_open
from tests.test_events import cam as cam
from tests.test_events import home as home
from tests.test_events import machine as machine
from tests.test_events import owner as owner
from tests.test_zones import Headers, fields

URL = f"{API}/incidents"


@pytest.fixture
def event(client: TestClient, cam: dict[str, Any], machine: Headers) -> str:
    return saved(client, machine, cam["id"])


@pytest.fixture
def other(client: TestClient, other_homeowner: Account) -> Headers:
    return login(client, other_homeowner)


def create(client: TestClient, owner: Headers, event_id: str, /, **changes: Any) -> httpx.Response:
    body = {"title": "Someone at the gate", "severity": "low", "event_id": event_id}
    return client.post(URL, headers=owner, json=body | changes)


@pytest.fixture
def incident(client: TestClient, owner: Headers, event: str) -> dict[str, Any]:
    res = create(client, owner, event)
    assert res.status_code == 201, res.text
    return dict(res.json())


def review(client: TestClient, owner: Headers, event_id: str, **body: Any) -> httpx.Response:
    return client.post(f"{API}/events/{event_id}/review", headers=owner, json=body)


def false_alarm(client: TestClient, owner: Headers, event_id: str) -> httpx.Response:
    return review(client, owner, event_id, status="false_alarm", reason="Animal")


def number(label: str) -> int:
    return int(label.split("-")[1])


def rows(db: Session, table: str) -> int:
    db.rollback()
    return int(db.execute(text(f"SELECT count(*) FROM {table}")).scalar_one())  # noqa: S608 - names in this file


# --- Create -----------------------------------------------------------------


def test_create_from_an_event(client: TestClient, owner: Headers, event: str) -> None:
    res = create(client, owner, event, title="  Someone at the gate  ", severity="medium")
    assert res.status_code == 201
    got = res.json()
    assert got["id"].startswith("INC-") and got["event_ids"] == [event] and got["notes"] == []
    assert (got["title"], got["status"], got["severity"], got["camera_name"]) == (
        "Someone at the gate", "open", "medium", "Front gate")
    assert [(a["kind"], a["by"], a["text"]) for a in got["activity"]] == [
        ("created", "Ayesha Khan", f"Incident created from {event}")]
    assert client.get(f"{URL}/{got['id']}", headers=owner).json() == got
    assert client.get(f"{API}/events/{event}", headers=owner).json()["incident_id"] == got["id"]
    assert client.get(f"{API}/events", headers=owner).json()["items"][0]["incident_id"] == got["id"]


def test_one_event_has_at_most_one_incident(client: TestClient, owner: Headers, event: str, incident: dict[str, Any],
                                            db: Session) -> None:
    res = create(client, owner, event)
    assert answer(res) == (409, "ALREADY_LINKED")
    assert res.json()["error"]["message"] == f"This event is already part of {incident['id']}."
    assert rows(db, "incidents") == 1
    # Not only this code: the database refuses it too.
    second = db.execute(text("INSERT INTO incidents (property_id, title, severity, camera_name, created_at, updated_at) "
                             "SELECT property_id, 'Second', 'low', 'x', now(), now() FROM incidents RETURNING id"))
    with pytest.raises(IntegrityError):
        db.execute(text("INSERT INTO incident_events (event_id, incident_id) VALUES (:e, :i)"),
                   {"e": number(event), "i": second.scalar_one()})


def at_once(db: Session, lock: str, key: int, count: int,
            request: Callable[[], httpx.Response]) -> list[httpx.Response]:
    """Holds the row until all requests wait for it, so they really meet."""
    db.execute(text(f"SELECT id FROM {lock} WHERE id = :i FOR UPDATE"), {"i": key})  # noqa: S608 - names in this file
    answers: list[httpx.Response] = []
    threads = [threading.Thread(target=lambda: answers.append(request())) for _ in range(count)]
    for t in threads:
        t.start()
    waiting, deadline = 0, time.monotonic() + 10
    while waiting < count and time.monotonic() < deadline:
        with get_engine().connect() as conn:
            waiting = conn.execute(text("SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() "
                                        "AND wait_event_type = 'Lock'")).scalar_one()
        time.sleep(0.05)
    db.commit()
    for t in threads:
        t.join(15)
    assert waiting == count and len(answers) == count
    return answers


def test_two_creates_at_once(client: TestClient, owner: Headers, event: str, db: Session) -> None:
    answers = at_once(db, "events", number(event), 2, lambda: create(client, owner, event))
    assert sorted(a.status_code for a in answers) == [201, 409]
    made = next(a for a in answers if a.status_code == 201).json()["id"]
    refused = next(a for a in answers if a.status_code == 409)
    assert refused.json()["error"]["message"] == f"This event is already part of {made}."
    assert rows(db, "incidents") == rows(db, "incident_events") == rows(db, "incident_activity") == 1


def test_numbers_come_from_a_sequence(client: TestClient, owner: Headers, event: str, home: dict[str, Any],
                                      db: Session) -> None:
    """Another incident is being saved right now. "Last number + 1" would give both the same number."""
    first = db.execute(text("INSERT INTO incidents (property_id, title, severity, camera_name, created_at, updated_at) "
                            "VALUES (:p, 'Other', 'low', 'x', now(), now()) RETURNING id"), {"p": home["id"]}).scalar_one()
    assert create(client, owner, event).json()["id"] == f"INC-{first + 1}"
    db.commit()
    assert rows(db, "incidents") == 2


def test_a_false_alarm_cannot_start_an_incident(client: TestClient, owner: Headers, event: str, db: Session) -> None:
    assert false_alarm(client, owner, event).status_code == 200
    res = create(client, owner, event)
    assert answer(res) == (409, "FALSE_ALARM")
    assert res.json()["error"]["message"] == (
        "This event is marked as a false alarm, so it cannot start an incident.")
    assert rows(db, "incidents") == 0
    review(client, owner, event, status="confirmed")
    assert create(client, owner, event).status_code == 201


def test_marked_as_a_false_alarm_at_the_same_moment(client: TestClient, owner: Headers, event: str,
                                                    db: Session) -> None:
    """The review is saved but not committed when the incident is created."""
    db.execute(text("UPDATE events SET review_status = 'false_alarm', review_reason = 'Animal', reviewed_at = now()"))
    assert answer(while_open(db, lambda: create(client, owner, event))) == (409, "FALSE_ALARM")
    assert rows(db, "incidents") == 0


@pytest.mark.parametrize(("change", "field", "message"), [
    ({"title": " ab "}, "title", "Use 3 to 80 characters."),
    ({"title": "x" * 81}, "title", "Use 3 to 80 characters."),
    ({"severity": "high"}, "severity", "Choose a severity."),
    ({"event_id": "EVT-999999"}, "event_id", "Choose one of your events."),
    ({"event_id": "1"}, "event_id", "Choose one of your events."),
    ({"status": "closed"}, "status", "This field is not allowed."),
])
def test_invalid_fields(client: TestClient, owner: Headers, event: str, change: dict[str, Any], field: str,
                        message: str) -> None:
    res = create(client, owner, event, **change)
    assert res.status_code == 422 and fields(res) == {field: message}


# --- Status, escalate, reopen, notes ----------------------------------------


def act(client: TestClient, owner: Headers, incident: dict[str, Any], what: str, **body: Any) -> httpx.Response:
    return client.post(f"{URL}/{incident['id']}/{what}", headers=owner, json=body)


def test_the_whole_story_with_its_history(client: TestClient, owner: Headers, incident: dict[str, Any]) -> None:
    too_short = act(client, owner, incident, "escalate", reason="  no  ")
    assert fields(too_short) == {"reason": "Say why you are escalating it (at least 5 characters)."}
    assert fields(act(client, owner, incident, "escalate", reason="x" * 201)) == {"reason": "Use 200 characters or fewer."}
    assert act(client, owner, incident, "escalate", reason=" Seen twice ").json()["severity"] == "medium"
    assert act(client, owner, incident, "escalate", reason="Broke the latch").json()["severity"] == "critical"
    assert answer(act(client, owner, incident, "escalate", reason="Even more")) == (409, "ALREADY_CRITICAL")

    same = act(client, owner, incident, "status", status="open")
    assert answer(same) == (409, "NO_CHANGE")
    assert same.json()["error"]["message"] == "The incident is already Open."
    assert fields(act(client, owner, incident, "status", status="done")) == {"status": "Choose a status."}
    assert act(client, owner, incident, "status", status="under_review").json()["status"] == "under_review"
    assert act(client, owner, incident, "status", status="closed").json()["status"] == "closed"

    assert answer(act(client, owner, incident, "escalate", reason="Seen again")) == (409, "CLOSED")
    assert fields(act(client, owner, incident, "status", status="open")) == {
        "reason": "Say why you are reopening it (at least 5 characters)."}
    assert act(client, owner, incident, "status", status="under_review", reason="Came back").status_code == 200

    assert fields(act(client, owner, incident, "notes", text="  ")) == {"text": "Write a note."}
    assert fields(act(client, owner, incident, "notes", text="x" * 1001)) == {"text": "Use 1000 characters or fewer."}
    act(client, owner, incident, "notes", text=" Called the guard. ")
    clock.advance(timedelta(minutes=1))
    got = act(client, owner, incident, "notes", text="He is on his way.").json()
    assert [(n["text"], n["by"]) for n in got["notes"]] == [("He is on his way.", "Ayesha Khan"),
                                                            ("Called the guard.", "Ayesha Khan")]
    assert [(a["kind"], a["text"]) for a in got["activity"]] == [
        ("note", "Added a note"),
        ("note", "Added a note"),
        ("reopened", "Reopened as Under review: Came back"),
        ("status", "Status changed to Closed"),
        ("status", "Status changed to Under review"),
        ("escalated", "Escalated from Medium to Critical: Broke the latch"),
        ("escalated", "Escalated from Low to Medium: Seen twice"),
        ("created", f"Incident created from {incident['event_ids'][0]}"),
    ]
    assert got["updated_at"] == got["activity"][0]["at"] > got["created_at"]
    assert client.get(f"{URL}/{incident['id']}", headers=owner).json() == got


def test_two_escalations_at_once_take_two_steps(client: TestClient, owner: Headers, incident: dict[str, Any],
                                                db: Session) -> None:
    answers = at_once(db, "incidents", number(incident["id"]), 2,
                      lambda: act(client, owner, incident, "escalate", reason="Seen again"))
    assert [a.status_code for a in answers] == [200, 200]
    got = client.get(f"{URL}/{incident['id']}", headers=owner).json()
    assert got["severity"] == "critical"
    assert [a["text"] for a in got["activity"]][:2] == ["Escalated from Medium to Critical: Seen again",
                                                        "Escalated from Low to Medium: Seen again"]


def test_two_status_changes_at_once(client: TestClient, owner: Headers, incident: dict[str, Any], db: Session) -> None:
    """Both close it. Only one did, so there is one history entry, and the other one is told."""
    answers = at_once(db, "incidents", number(incident["id"]), 2,
                      lambda: act(client, owner, incident, "status", status="closed"))
    assert sorted(a.status_code for a in answers) == [200, 409]
    got = client.get(f"{URL}/{incident['id']}", headers=owner).json()
    assert [a["text"] for a in got["activity"]].count("Status changed to Closed") == 1


def test_notes_at_once_are_all_kept(client: TestClient, owner: Headers, incident: dict[str, Any], db: Session) -> None:
    at_once(db, "incidents", number(incident["id"]), 4,
            lambda: act(client, owner, incident, "notes", text="Checked it"))
    got = client.get(f"{URL}/{incident['id']}", headers=owner).json()
    assert len(got["notes"]) == 4 and [a["kind"] for a in got["activity"]] == ["note"] * 4 + ["created"]


# --- The event behind it ----------------------------------------------------


def test_the_event_becomes_a_false_alarm_later(client: TestClient, owner: Headers, event: str,
                                               incident: dict[str, Any]) -> None:
    res = false_alarm(client, owner, event)
    assert res.status_code == 200
    assert (res.json()["review"]["status"], res.json()["incident_id"]) == ("false_alarm", incident["id"])
    assert client.get(f"{URL}/{incident['id']}", headers=owner).json() == incident  # nothing was removed
    assert act(client, owner, incident, "status", status="closed").status_code == 200


def test_two_reviews_at_once(client: TestClient, owner: Headers, event: str, db: Session) -> None:
    """The second one waits for the first. A mix of both would be neither."""
    db.execute(text("UPDATE events SET review_status = 'false_alarm', review_reason = 'Animal', reviewed_at = now()"))
    res = while_open(db, lambda: review(client, owner, event, status="confirmed"))
    assert res.status_code == 200
    assert (res.json()["review"]["status"], res.json()["review"]["reason"]) == ("confirmed", None)


def test_the_incident_stays_after_its_camera_is_removed(client: TestClient, owner: Headers, cam: dict[str, Any],
                                                        incident: dict[str, Any]) -> None:
    assert client.delete(f"{API}/cameras/{cam['id']}", headers=owner).status_code == 204
    assert client.get(f"{URL}/{incident['id']}", headers=owner).json() == incident


# --- List and access --------------------------------------------------------


def test_list_with_filters(client: TestClient, owner: Headers, cam: dict[str, Any], machine: Headers) -> None:
    first = create(client, owner, saved(client, machine, cam["id"])).json()
    clock.advance(timedelta(minutes=2))
    second = create(client, owner, saved(client, machine, cam["id"]), severity="critical").json()
    act(client, owner, second, "status", status="closed")

    def ids(**params: Any) -> list[str]:
        res = client.get(URL, headers=owner, params=params)
        assert res.status_code == 200, res.text
        return [i["id"] for i in res.json()["items"]]

    assert ids() == [second["id"], first["id"]]
    assert ids(status="open") == [first["id"]]
    assert ids(severity="critical") == [second["id"]]
    assert ids(status="open", severity="critical") == []
    assert ids(**{"from": second["created_at"]}) == [second["id"]]
    assert client.get(URL, headers=owner, params={"status": "done"}).status_code == 422


def test_another_homeowner_gets_nothing(client: TestClient, other: Headers, admin: Account, event: str,
                                        incident: dict[str, Any], owner: Headers, db: Session) -> None:
    assert client.get(URL, headers=other).json() == {"items": []}
    url = f"{URL}/{incident['id']}"
    tries = [client.get(url, headers=other),
             act(client, other, incident, "status", status="closed"),
             act(client, other, incident, "escalate", reason="Seen again"),
             act(client, other, incident, "notes", text="Hello")]
    assert [answer(r) for r in tries] == [(404, "NOT_FOUND")] * 4
    # The same answer as for an event that does not exist.
    assert fields(create(client, other, event)) == {"event_id": "Choose one of your events."}
    assert client.get(url, headers=owner).json() == incident
    assert rows(db, "incident_notes") == 0 and rows(db, "incidents") == 1
    for unknown in ("INC-999999", "INC-0", "1001", "INC-99999999999999999999", "x"):
        assert client.get(f"{URL}/{unknown}", headers=owner).status_code == 404
    boss = login(client, admin)
    assert client.get(URL, headers=boss).status_code == client.get(url, headers=boss).status_code == 403
    assert client.get(url).status_code == 401
