"""Zones, AI settings and camera status that goes stale (phase 1)."""

import json
import threading
import time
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
from tests.conftest import API, Account, login, make_camera, make_property
from tests.test_cameras import machine_token

Headers = dict[str, str]
SQUARE = [[0.1, 0.1], [0.4, 0.1], [0.4, 0.4]]
ALL_ON = {"person_tracking": True, "unauthorized_entry": True, "suspicious_activity": True, "fire_smoke": True}


@pytest.fixture
def owner(client: TestClient, homeowner: Account) -> Headers:
    return login(client, homeowner)


@pytest.fixture
def home(client: TestClient, owner: Headers) -> dict[str, Any]:
    return make_property(client, owner)


@pytest.fixture
def cam(client: TestClient, owner: Headers, home: dict[str, Any]) -> dict[str, Any]:
    return make_camera(client, owner, home["id"])


def zone_body(camera_id: str, **changes: Any) -> dict[str, Any]:
    return {"camera_id": camera_id, "name": "Porch", "kind": "restricted", "points": SQUARE, "direction": None,
            **changes}


def add_zone(client: TestClient, owner: Headers, camera_id: str, **changes: Any) -> dict[str, Any]:
    res = client.post(f"{API}/zones", headers=owner, json=zone_body(camera_id, **changes))
    assert res.status_code == 201, res.text
    return dict(res.json())


def fields(res: httpx.Response) -> dict[str, str]:
    assert res.status_code == 422, res.text
    return dict(res.json()["error"]["details"]["fields"])


# --- Zones ------------------------------------------------------------------


def test_create_list_edit_and_delete_zones(client: TestClient, owner: Headers, home: dict[str, Any],
                                           cam: dict[str, Any]) -> None:
    porch = add_zone(client, owner, cam["id"], name="  Porch ")
    assert porch["name"] == "Porch" and porch["points"] == SQUARE and porch["direction"] is None
    line = add_zone(client, owner, cam["id"], name="Wall", kind="line", points=[[0, 0.5], [1, 0.5]], direction="in")
    assert line["kind"] == "line" and line["direction"] == "in" and line["points"] == [[0, 0.5], [1, 0.5]]
    back = make_camera(client, owner, home["id"], "Backyard", "rtsp://192.168.1.21/s1")
    add_zone(client, owner, back["id"], kind="exclusion")  # the same name on another camera is fine

    one = client.get(f"{API}/zones", headers=owner, params={"camera_id": cam["id"]}).json()["items"]
    assert [z["name"] for z in one] == ["Porch", "Wall"]
    assert len(client.get(f"{API}/zones", headers=owner).json()["items"]) == 3

    edit = {"name": "PORCH", "kind": "loitering", "points": [*SQUARE, [0.1, 0.4]], "direction": "in"}
    res = client.put(f"{API}/zones/{porch['id']}", headers=owner, json=edit)
    assert res.status_code == 200, res.text
    # Its own name may change case; only lines have a direction.
    assert res.json()["name"] == "PORCH" and res.json()["kind"] == "loitering" and res.json()["direction"] is None
    assert len(res.json()["points"]) == 4 and res.json()["camera_id"] == cam["id"]

    assert client.delete(f"{API}/zones/{porch['id']}", headers=owner).status_code == 204
    assert client.delete(f"{API}/zones/{porch['id']}", headers=owner).status_code == 404


@pytest.mark.parametrize(("changes", "field"), [
    ({"points": SQUARE[:2]}, "points"),
    ({"points": [[0.5, 0.5]] * 21}, "points"),
    ({"points": []}, "points"),
    ({"points": [[0.1, 0.1], [1.5, 0.2], [0.3, 0.3]]}, "points"),
    ({"points": [[0.1, 0.1], [-0.1, 0.2], [0.3, 0.3]]}, "points"),
    ({"points": [[0.1, 0.1], [0.2], [0.3, 0.3]]}, "points"),
    ({"points": [[0.1, 0.1], ["0.2", 0.2], [0.3, 0.3]]}, "points"),
    ({"points": [[0.1, 0.1], [True, 0.2], [0.3, 0.3]]}, "points"),
    ({"points": "square"}, "points"),
    ({"kind": "line", "points": SQUARE, "direction": "in"}, "points"),
    ({"kind": "line", "points": SQUARE[:2]}, "direction"),
    ({"kind": "line", "points": SQUARE[:2], "direction": "sideways"}, "direction"),
    ({"kind": "face_recognition"}, "kind"),
    ({"name": "   "}, "name"),
    ({"name": "x" * 61}, "name"),
])
def test_invalid_zones_are_refused(client: TestClient, owner: Headers, cam: dict[str, Any],
                                   changes: dict[str, Any], field: str) -> None:
    res = client.post(f"{API}/zones", headers=owner, json=zone_body(cam["id"], **changes))
    assert list(fields(res)) == [field]
    zone = add_zone(client, owner, cam["id"], name="Good")
    body = {k: v for k, v in zone_body(cam["id"], **changes).items() if k != "camera_id"}
    assert list(fields(client.put(f"{API}/zones/{zone['id']}", headers=owner, json=body))) == [field]
    assert len(client.get(f"{API}/zones", headers=owner).json()["items"]) == 1


def test_points_that_are_not_real_numbers_are_refused(client: TestClient, owner: Headers, cam: dict[str, Any]) -> None:
    good = json.dumps(zone_body(cam["id"], points=[[0.5, 0.1], [0.4, 0.5], [0.4, 0.4]]))
    raw = good.replace("[0.5, 0.1]", "[NaN, 0.1]").replace("[0.4, 0.5]", "[0.4, Infinity]")
    assert "NaN" in raw and "Infinity" in raw
    res = client.post(f"{API}/zones", headers={**owner, "Content-Type": "application/json"}, content=raw)
    assert res.status_code == 422


def test_another_homeowners_cameras_and_zones_are_not_found(client: TestClient, owner: Headers, cam: dict[str, Any],
                                                            other_homeowner: Account, admin: Account) -> None:
    zone = add_zone(client, owner, cam["id"])
    theirs = login(client, other_homeowner)
    settings = f"{API}/cameras/{cam['id']}/ai-settings"
    edit = {"name": "Hacked", "kind": "restricted", "points": SQUARE, "direction": None}
    for method, url, body in (
        ("GET", f"{API}/zones?camera_id={cam['id']}", None),
        ("POST", f"{API}/zones", zone_body(cam["id"], name="Hacked")),
        ("PUT", f"{API}/zones/{zone['id']}", edit),
        ("DELETE", f"{API}/zones/{zone['id']}", None),
        ("GET", settings, None),
        ("PUT", settings, {"sensitivity": "low", "face_obscured": False}),
        ("PUT", f"{API}/zones/not-an-id", edit),
    ):
        assert client.request(method, url, headers=theirs, json=body).status_code == 404, (method, url)
    assert client.get(f"{API}/zones", headers=theirs).json()["items"] == []
    assert client.get(f"{API}/zones", headers=login(client, admin)).status_code == 403
    assert client.get(f"{API}/zones").status_code == 401
    assert [z["name"] for z in client.get(f"{API}/zones", headers=owner).json()["items"]] == ["Porch"]


def test_deleting_a_camera_deletes_its_zones(client: TestClient, owner: Headers, home: dict[str, Any],
                                             cam: dict[str, Any], db: Session) -> None:
    add_zone(client, owner, cam["id"])
    back = make_camera(client, owner, home["id"], "Backyard", "rtsp://192.168.1.21/s1")
    kept = add_zone(client, owner, back["id"])
    assert client.delete(f"{API}/cameras/{cam['id']}", headers=owner).status_code == 204
    assert [str(i) for i in db.execute(text("SELECT id FROM zones")).scalars()] == [kept["id"]]


# --- Zone names are unique per camera, also when two requests arrive together ---


def test_zone_names_are_unique_per_camera_ignoring_case(client: TestClient, owner: Headers,
                                                        cam: dict[str, Any]) -> None:
    add_zone(client, owner, cam["id"])
    wall = add_zone(client, owner, cam["id"], name="Wall")
    taken = {"name": "This camera already has a zone with this name."}
    assert fields(client.post(f"{API}/zones", headers=owner, json=zone_body(cam["id"], name="pORCH"))) == taken
    edit = {"name": "porch", "kind": "restricted", "points": SQUARE, "direction": None}
    assert fields(client.put(f"{API}/zones/{wall['id']}", headers=owner, json=edit)) == taken


@pytest.mark.parametrize("method", ["POST", "PUT"])
def test_the_database_stops_the_same_name_saved_at_the_same_moment(
        client: TestClient, owner: Headers, cam: dict[str, Any], db: Session, method: str) -> None:
    """Another transaction has saved "PORCH" but not committed, so the name check cannot see it."""
    wall = add_zone(client, owner, cam["id"], name="Wall")
    db.execute(text("INSERT INTO zones (id, camera_id, name, kind, points, created_at, updated_at) VALUES "
                    "(gen_random_uuid(), :c, 'PORCH', 'restricted', '[[0,0],[1,0],[1,1]]', now(), now())"),
               {"c": cam["id"]})
    results: list[httpx.Response] = []

    def send() -> None:
        body = zone_body(cam["id"])
        if method == "PUT":
            del body["camera_id"]
        url = f"{API}/zones" + (f"/{wall['id']}" if method == "PUT" else "")
        results.append(client.request(method, url, headers=owner, json=body))

    thread = threading.Thread(target=send)
    thread.start()
    try:
        deadline = time.monotonic() + 10
        waiting = 0
        while not waiting and time.monotonic() < deadline:
            with get_engine().connect() as conn:  # the request is now held by the unique index
                waiting = conn.execute(text("SELECT count(*) FROM pg_stat_activity WHERE datname = "
                                            "current_database() AND wait_event_type = 'Lock'")).scalar_one()
            time.sleep(0.05)
    finally:
        db.commit()
        thread.join(15)
    assert waiting == 1
    assert fields(results[0]) == {"name": "This camera already has a zone with this name."}
    names = {z["name"] for z in client.get(f"{API}/zones", headers=owner).json()["items"]}
    assert names == {"PORCH", "Wall"}


@pytest.mark.parametrize(("kind", "points", "direction"), [
    ("line", "[[0,0],[1,1]]", None),
    ("line", "[[0,0],[1,1],[1,0]]", "in"),
    ("restricted", "[[0,0],[1,1]]", None),
    ("restricted", "[[0,0],[1,1],[1,0]]", "in"),
    ("other", "[[0,0],[1,1],[1,0]]", None),
])
def test_database_rules_for_zones(cam: dict[str, Any], db: Session, kind: str, points: str,
                                  direction: str | None) -> None:
    with pytest.raises(IntegrityError):
        db.execute(text("INSERT INTO zones (id, camera_id, name, kind, points, direction, created_at, updated_at) "
                        "VALUES (gen_random_uuid(), :c, 'X', :k, CAST(:p AS jsonb), :d, now(), now())"),
                   {"c": cam["id"], "k": kind, "p": points, "d": direction})
    db.rollback()


# --- AI settings --------------------------------------------------------------


def test_ai_settings_defaults_and_changes(client: TestClient, owner: Headers, cam: dict[str, Any]) -> None:
    url = f"{API}/cameras/{cam['id']}/ai-settings"
    first = client.get(url, headers=owner).json()
    assert first["camera_id"] == cam["id"]
    assert first["sensitivity"] == "medium" and first["face_obscured"] is False
    saved = client.put(url, headers=owner, json={"sensitivity": "high", "face_obscured": True})
    assert saved.status_code == 200 and saved.json()["sensitivity"] == "high" and saved.json()["face_obscured"] is True
    assert client.get(url, headers=owner).json() == saved.json()
    # The four switches still work and are not changed by these settings.
    assert client.get(f"{API}/cameras/{cam['id']}", headers=owner).json()["ai_features"] == ALL_ON
    assert fields(client.put(url, headers=owner, json={"sensitivity": "max", "face_obscured": "yes"})) == {
        "sensitivity": "Choose Low, Medium or High.", "face_obscured": "Choose on or off."}


def test_pipeline_never_says_running(client: TestClient, owner: Headers, home: dict[str, Any], cam: dict[str, Any],
                                     capsys: pytest.CaptureFixture[str]) -> None:
    url = f"{API}/cameras/{cam['id']}/ai-settings"

    def pipeline() -> str:
        return str(client.get(url, headers=owner).json()["pipeline"]["status"])

    assert pipeline() == "not_set_up"
    client.post(f"{API}/machine/status", headers=machine_token(capsys, home["id"]),
                json={"cameras": [{"camera_id": cam["id"], "health": "ok"}]})
    camera = client.get(f"{API}/cameras/{cam['id']}", headers=owner).json()
    assert camera["status"] == "online" and camera["ai_active"] is False
    assert pipeline() == "not_set_up"
    client.post(f"{API}/cameras/{cam['id']}/privacy", headers=owner, json={"enabled": True})
    assert pipeline() == "stopped"
    client.post(f"{API}/cameras/{cam['id']}/privacy", headers=owner, json={"enabled": False})
    client.put(f"{API}/cameras/{cam['id']}/ai-features", headers=owner, json=dict.fromkeys(ALL_ON, False))
    assert pipeline() == "stopped"


def test_face_obscured_is_never_on_without_suspicious_activity(
        client: TestClient, owner: Headers, home: dict[str, Any], cam: dict[str, Any], db: Session,
        capsys: pytest.CaptureFixture[str]) -> None:
    settings, switches = (f"{API}/cameras/{cam['id']}/{p}" for p in ("ai-settings", "ai-features"))
    machine = machine_token(capsys, home["id"])

    def sent_to_machine() -> bool:
        return bool(client.get(f"{API}/machine/cameras", headers=machine).json()["items"][0]["face_obscured"])

    client.put(settings, headers=owner, json={"sensitivity": "low", "face_obscured": True})
    assert sent_to_machine() is True
    client.put(switches, headers=owner, json={**ALL_ON, "suspicious_activity": False})
    after = client.get(settings, headers=owner).json()
    assert after["face_obscured"] is False and after["sensitivity"] == "low"
    assert sent_to_machine() is False
    assert fields(client.put(settings, headers=owner, json={"sensitivity": "low", "face_obscured": True})) == {
        "face_obscured": "Turn on suspicious activity for this camera first."}
    client.put(switches, headers=owner, json=ALL_ON)
    assert sent_to_machine() is False  # stays off until the Homeowner turns it on again

    # Even if the stored values disagree (e.g. saved by the old API during a deploy).
    db.execute(text("UPDATE ai_settings SET face_obscured = true, suspicious_activity = false"))
    db.commit()
    assert sent_to_machine() is False
    assert client.get(settings, headers=owner).json()["face_obscured"] is False


def test_machine_gets_zones_and_ai_settings_of_its_own_property_only(
        client: TestClient, owner: Headers, home: dict[str, Any], cam: dict[str, Any],
        capsys: pytest.CaptureFixture[str]) -> None:
    add_zone(client, owner, cam["id"])
    add_zone(client, owner, cam["id"], name="Wall", kind="line", points=[[0, 0.5], [1, 0.5]], direction="both")
    client.put(f"{API}/cameras/{cam['id']}/ai-settings", headers=owner,
               json={"sensitivity": "high", "face_obscured": True})
    other_home = make_property(client, owner, "Parents' house")
    door = make_camera(client, owner, other_home["id"], "Door", "rtsp://10.1.1.1/x")
    add_zone(client, owner, door["id"], name="Secret zone")

    res = client.get(f"{API}/machine/cameras", headers=machine_token(capsys, home["id"]))
    assert "Secret zone" not in res.text and len(res.json()["items"]) == 1
    item = res.json()["items"][0]
    assert item["sensitivity"] == "high" and item["face_obscured"] is True
    assert [(z["name"], z["kind"], z["points"], z["direction"]) for z in item["zones"]] == [
        ("Porch", "restricted", SQUARE, None), ("Wall", "line", [[0, 0.5], [1, 0.5]], "both")]
    # A camera without zones gets an empty list.
    other = client.get(f"{API}/machine/cameras", headers=machine_token(capsys, other_home["id"])).json()["items"][0]
    assert other["sensitivity"] == "medium" and [z["name"] for z in other["zones"]] == ["Secret zone"]
    client.delete(f"{API}/zones/{other['zones'][0]['id']}", headers=owner)
    again = client.get(f"{API}/machine/cameras", headers=machine_token(capsys, other_home["id"])).json()["items"][0]
    assert again["zones"] == []


# --- Status goes stale after 2 minutes ----------------------------------------


def status_of(client: TestClient, owner: Headers, camera_id: str) -> tuple[str, str | None]:
    one = client.get(f"{API}/cameras/{camera_id}", headers=owner).json()
    listed = next(c for c in client.get(f"{API}/cameras", headers=owner).json()["items"] if c["id"] == camera_id)
    assert (one["status"], one["error_reason"]) == (listed["status"], listed["error_reason"])
    assert one["ai_active"] is False
    return one["status"], one["error_reason"]


def feed_state(client: TestClient, owner: Headers, camera_id: str) -> str:
    s = client.post(f"{API}/cameras/{camera_id}/stream-session", headers=owner).json()
    res = client.get(f"{s['gateway_url']}/session", headers={"Authorization": f"Bearer {s['token']}"})
    return str(res.json()["state"])


@pytest.mark.parametrize(("health", "fresh", "feed"), [
    ("ok", ("online", None), "live"),
    ("auth_failed", ("error", "wrong_password"), "error"),
    ("no_response", ("offline", "no_response"), "offline"),
])
def test_a_camera_goes_offline_two_minutes_after_the_last_report(
        client: TestClient, owner: Headers, home: dict[str, Any], cam: dict[str, Any],
        capsys: pytest.CaptureFixture[str], health: str, fresh: tuple[str, str | None], feed: str) -> None:
    machine = machine_token(capsys, home["id"])
    report = {"cameras": [{"camera_id": cam["id"], "health": health}]}
    assert client.post(f"{API}/machine/status", headers=machine, json=report).json()["updated"] == 1
    clock.advance(timedelta(seconds=110))
    assert status_of(client, owner, cam["id"]) == fresh
    assert feed_state(client, owner, cam["id"]) == feed
    clock.advance(timedelta(seconds=11))
    assert status_of(client, owner, cam["id"]) == ("offline", "machine_offline")
    assert feed_state(client, owner, cam["id"]) == "offline"
    # Asking for the camera list is not a report about the cameras.
    client.get(f"{API}/machine/cameras", headers=machine)
    assert status_of(client, owner, cam["id"]) == ("offline", "machine_offline")
    client.post(f"{API}/machine/status", headers=machine, json=report)
    assert status_of(client, owner, cam["id"]) == fresh


def finish_job(client: TestClient, machine: Headers, health: str) -> None:
    job = client.get(f"{API}/machine/jobs", headers=machine).json()["items"][0]
    assert client.post(f"{API}/machine/jobs/{job['id']}/result", headers=machine,
                       json={"health": health}).status_code == 204


NEW_DETAILS = {"rtsp_url": "rtsp://192.168.1.99/new", "username": "u", "password": "p"}


@pytest.mark.parametrize(("path", "body"), [("test", None), ("connection-change", NEW_DETAILS)])
def test_test_and_connection_change_results_count_as_reports(
        client: TestClient, owner: Headers, home: dict[str, Any], cam: dict[str, Any], db: Session,
        capsys: pytest.CaptureFixture[str], path: str, body: dict[str, str] | None) -> None:
    machine = machine_token(capsys, home["id"])
    assert status_of(client, owner, cam["id"]) == ("offline", "waiting_for_machine")
    assert client.post(f"{API}/cameras/{cam['id']}/{path}", headers=owner, json=body).status_code == 202
    finish_job(client, machine, "ok")
    assert db.execute(text("SELECT last_report_at FROM cameras")).scalar_one() is not None
    assert status_of(client, owner, cam["id"]) == ("online", None)
    clock.advance(timedelta(seconds=121))
    assert status_of(client, owner, cam["id"]) == ("offline", "machine_offline")


def test_a_rejected_connection_change_is_a_report_but_never_revives_an_old_status(
        client: TestClient, owner: Headers, home: dict[str, Any], cam: dict[str, Any], db: Session,
        capsys: pytest.CaptureFixture[str]) -> None:
    machine = machine_token(capsys, home["id"])
    ok = {"cameras": [{"camera_id": cam["id"], "health": "ok"}]}
    url = f"{API}/cameras/{cam['id']}/connection-change"

    def last_report() -> Any:
        db.rollback()
        return db.execute(text("SELECT last_report_at FROM cameras")).scalar_one()

    # Fresh status: kept, and the report time moves on.
    client.post(f"{API}/machine/status", headers=machine, json=ok)
    before = last_report()
    clock.advance(timedelta(seconds=100))
    client.post(url, headers=owner, json=NEW_DETAILS)
    finish_job(client, machine, "no_response")
    assert last_report() - before >= timedelta(seconds=100)
    clock.advance(timedelta(seconds=100))
    assert status_of(client, owner, cam["id"]) == ("online", None)

    # Old status: the failed test of other details does not prove the camera is online again.
    clock.advance(timedelta(minutes=10))
    client.post(url, headers=owner, json=NEW_DETAILS)
    finish_job(client, machine, "no_response")
    assert status_of(client, owner, cam["id"]) == ("offline", "waiting_for_machine")
    client.post(f"{API}/machine/status", headers=machine, json=ok)
    assert status_of(client, owner, cam["id"]) == ("online", None)
