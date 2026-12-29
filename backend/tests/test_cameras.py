"""CM-01..CM-10 cameras (with the on-premises machine reporting) and property isolation."""

from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app import clock
from app.cli import main as cli
from tests.conftest import (
    API,
    CAMERA_SECRET_PASSWORD,
    CAMERA_SECRET_URL,
    CAMERA_SECRET_USER,
    Account,
    login,
    make_camera,
    make_property,
)


@pytest.fixture
def owner(client: TestClient, homeowner: Account) -> dict[str, str]:
    return login(client, homeowner)


@pytest.fixture
def home(client: TestClient, owner: dict[str, str]) -> dict[str, str]:
    return make_property(client, owner)


def machine_token(capsys: pytest.CaptureFixture[str], property_id: str) -> dict[str, str]:
    assert cli(["create-machine", "--property", property_id]) == 0
    token = capsys.readouterr().out.strip().splitlines()[-1]
    return {"Authorization": f"Bearer {token}"}


def test_add_camera_defaults(client: TestClient, owner: dict[str, str], home: dict[str, str]) -> None:
    cam = make_camera(client, owner, home["id"])
    assert cam["name"] == "Front gate" and cam["location_label"] == "Gate" and cam["property_name"] == "Home"
    assert cam["has_credentials"] is True and cam["privacy_mode"] is False
    # CM-05: all four AI features on for a new camera.
    assert cam["ai_features"] == {"person_tracking": True, "unauthorized_entry": True,
                                  "suspicious_activity": True, "fire_smoke": True}
    # Nothing has reported yet.
    assert cam["status"] == "offline" and cam["last_seen_at"] is None and cam["ai_active"] is False
    assert cam["error_reason"] == "waiting_for_machine"
    assert cam["last_test"] is None and cam["connection_change"] is None


def test_credentials_are_stored_encrypted(client: TestClient, owner: dict[str, str], home: dict[str, str],
                                          db: Session) -> None:
    make_camera(client, owner, home["id"])
    row = db.execute(text("SELECT rtsp_url_enc, username_enc, password_enc FROM camera_credentials")).one()
    raw = b"".join(bytes(v) for v in row)
    for secret in (CAMERA_SECRET_URL, CAMERA_SECRET_USER, CAMERA_SECRET_PASSWORD):
        assert secret.encode() not in raw
    assert all(bytes(v).startswith(b"gAAAA") for v in row)  # Fernet tokens


@pytest.mark.parametrize(("url", "message"), [
    ("", "Enter the camera's RTSP address."),
    ("not a url", "Enter a valid address, e.g. rtsp://<camera-ip>:554/stream1."),
    ("http://192.168.1.5/stream", "The address must start with rtsp:// or rtsps://."),
    ("rtsp://admin:pw@192.168.1.5/stream", "Remove the username and password from the address and enter them in their own fields."),
])
def test_rtsp_address_rules(client: TestClient, owner: dict[str, str], home: dict[str, str],
                            url: str, message: str) -> None:
    res = client.post(f"{API}/cameras", headers=owner, json={
        "property_id": home["id"], "name": "Gate", "rtsp_url": url, "username": "u", "password": "p"})
    assert res.status_code == 422
    assert res.json()["error"]["details"]["fields"]["rtsp_url"] == message
    assert "pw@" not in res.text  # the address is never echoed back


def test_camera_must_go_to_one_of_my_properties(client: TestClient, owner: dict[str, str],
                                                other_homeowner: Account) -> None:
    theirs = make_property(client, login(client, other_homeowner))
    res = client.post(f"{API}/cameras", headers=owner, json={
        "property_id": theirs["id"], "name": "Gate", "rtsp_url": CAMERA_SECRET_URL, "username": "u", "password": "p"})
    assert res.status_code == 422
    assert res.json()["error"]["details"]["fields"] == {"property_id": "Choose one of your properties."}


def test_duplicate_stream_is_checked_within_one_property(client: TestClient, owner: dict[str, str],
                                                        home: dict[str, str]) -> None:
    make_camera(client, owner, home["id"], rtsp_url="rtsp://192.168.1.20/stream1")
    # Same stream written differently: host case, default port, trailing slash.
    res = client.post(f"{API}/cameras", headers=owner, json={
        "property_id": home["id"], "name": "Copy", "rtsp_url": "RTSP://192.168.1.20:554/stream1/",
        "username": "u", "password": "p"})
    assert res.status_code == 409 and res.json()["error"]["code"] == "DUPLICATE_STREAM"
    assert res.json()["error"]["message"] == "This stream is already added as “Front gate” at Home. Nothing was saved."
    assert "192.168" not in res.text
    # Homes reuse private IPs: the same address at another property is fine.
    other = make_property(client, owner, "Parents' house")
    make_camera(client, owner, other["id"], rtsp_url="rtsp://192.168.1.20/stream1")


def test_moving_a_camera_checks_duplicates_at_the_new_property(client: TestClient, owner: dict[str, str],
                                                               home: dict[str, str]) -> None:
    other = make_property(client, owner, "Parents' house")
    make_camera(client, owner, other["id"], rtsp_url="rtsp://10.0.0.5/live")
    cam = make_camera(client, owner, home["id"], rtsp_url="rtsp://10.0.0.5/live")
    res = client.patch(f"{API}/cameras/{cam['id']}", headers=owner, json={"property_id": other["id"]})
    assert res.status_code == 409


def test_edit_name_location_and_property(client: TestClient, owner: dict[str, str], home: dict[str, str]) -> None:
    cam = make_camera(client, owner, home["id"])
    other = make_property(client, owner, "Parents' house")
    res = client.patch(f"{API}/cameras/{cam['id']}", headers=owner,
                       json={"name": "Main gate", "location_label": "", "property_id": other["id"]})
    assert res.status_code == 200
    body = res.json()
    assert body["name"] == "Main gate" and body["location_label"] is None and body["property_name"] == "Parents' house"
    filtered = client.get(f"{API}/cameras", headers=owner, params={"property_id": home["id"]}).json()["items"]
    assert filtered == []
    # Connection details cannot be changed with PATCH.
    assert client.patch(f"{API}/cameras/{cam['id']}", headers=owner, json={"rtsp_url": "rtsp://x/y"}).status_code == 422


def test_ai_feature_rules(client: TestClient, owner: dict[str, str], home: dict[str, str]) -> None:
    cam = make_camera(client, owner, home["id"])
    url = f"{API}/cameras/{cam['id']}/ai-features"
    bad = client.put(url, headers=owner, json={"person_tracking": False, "unauthorized_entry": True,
                                               "suspicious_activity": True, "fire_smoke": True})
    assert bad.status_code == 422
    assert bad.json()["error"]["details"]["fields"] == {
        "unauthorized_entry": "Turn on person detection and tracking first.",
        "suspicious_activity": "Turn on person detection and tracking first."}
    # Fire and smoke works on its own.
    ok = client.put(url, headers=owner, json={"person_tracking": False, "unauthorized_entry": False,
                                              "suspicious_activity": False, "fire_smoke": True})
    assert ok.status_code == 200 and ok.json()["ai_features"]["fire_smoke"] is True


def test_privacy_mode_is_audited(client: TestClient, owner: dict[str, str], home: dict[str, str],
                                 admin: Account) -> None:
    cam = make_camera(client, owner, home["id"])
    url = f"{API}/cameras/{cam['id']}/privacy"
    assert client.post(url, headers=owner, json={"enabled": "yes"}).status_code == 422
    on = client.post(url, headers=owner, json={"enabled": True})
    assert on.json()["privacy_mode"] is True and on.json()["ai_active"] is False
    client.post(url, headers=owner, json={"enabled": True})  # no change, no second entry
    client.post(url, headers=owner, json={"enabled": False})
    log = client.get(f"{API}/admin/audit-log", headers=login(client, admin)).json()["items"]
    assert [e["action"] for e in log] == ["camera.privacy_off", "camera.privacy_on"]
    assert log[0]["target_label"] == "Front gate (Home)" and log[0]["actor_name"] == "Ayesha Khan"


def test_cameras_of_other_homeowners_are_not_found(client: TestClient, owner: dict[str, str], home: dict[str, str],
                                                   other_homeowner: Account) -> None:
    cam = make_camera(client, owner, home["id"])
    theirs = login(client, other_homeowner)
    base = f"{API}/cameras/{cam['id']}"
    assert client.get(f"{API}/cameras", headers=theirs).json()["items"] == []
    for method, path, body in (
        ("GET", "", None), ("PATCH", "", {"name": "Hacked"}), ("DELETE", "", None), ("POST", "/test", None),
        ("POST", "/privacy", {"enabled": True}), ("POST", "/stream-session", None),
        ("PUT", "/ai-features", {"person_tracking": True, "unauthorized_entry": True, "suspicious_activity": True,
                                 "fire_smoke": True}),
        ("POST", "/connection-change", {"rtsp_url": "rtsp://1.2.3.4/x", "username": "u", "password": "p"}),
    ):
        assert client.request(method, base + path, headers=theirs, json=body).status_code == 404, (method, path)
    assert client.get(base, headers=owner).json()["name"] == "Front gate"


def test_delete_camera(client: TestClient, owner: dict[str, str], home: dict[str, str], db: Session) -> None:
    cam = make_camera(client, owner, home["id"])
    assert client.delete(f"{API}/cameras/{cam['id']}", headers=owner).status_code == 204
    assert client.get(f"{API}/cameras/{cam['id']}", headers=owner).status_code == 404
    assert db.execute(text("SELECT count(*) FROM camera_credentials")).scalar_one() == 0


# ---------------------------------------------------------------------------
# With the on-premises machine (CM-03, CM-04, CM-06, CM-10)
# ---------------------------------------------------------------------------


def test_connection_test_is_answered_by_the_machine(client: TestClient, owner: dict[str, str], home: dict[str, str],
                                                    capsys: pytest.CaptureFixture[str]) -> None:
    cam = make_camera(client, owner, home["id"])
    machine = machine_token(capsys, home["id"])
    started = client.post(f"{API}/cameras/{cam['id']}/test", headers=owner)
    assert started.status_code == 202 and started.json()["last_test"]["status"] == "pending"
    assert client.post(f"{API}/cameras/{cam['id']}/test", headers=owner).status_code == 409

    jobs = client.get(f"{API}/machine/jobs", headers=machine).json()["items"]
    assert len(jobs) == 1 and jobs[0]["kind"] == "test"
    # The machine needs the real address to connect; only it receives it.
    assert jobs[0]["rtsp_url"] == CAMERA_SECRET_URL and jobs[0]["password"] == CAMERA_SECRET_PASSWORD
    assert client.post(f"{API}/machine/jobs/{jobs[0]['id']}/result", headers=machine,
                       json={"health": "auth_failed"}).status_code == 204
    cam = client.get(f"{API}/cameras/{cam['id']}", headers=owner).json()
    assert cam["last_test"]["status"] == "failed"
    assert cam["last_test"]["message"] == "The camera rejected the username or password."
    assert cam["status"] == "error" and cam["error_reason"] == "wrong_password"
    assert client.get(f"{API}/machine/jobs", headers=machine).json()["items"] == []


def test_a_test_nobody_answers_fails_after_the_timeout(client: TestClient, owner: dict[str, str],
                                                       home: dict[str, str]) -> None:
    cam = make_camera(client, owner, home["id"])
    client.post(f"{API}/cameras/{cam['id']}/test", headers=owner)
    clock.advance(timedelta(seconds=121))
    test = client.get(f"{API}/cameras/{cam['id']}", headers=owner).json()["last_test"]
    assert test["status"] == "failed" and "did not answer" in test["message"]
    assert client.post(f"{API}/cameras/{cam['id']}/test", headers=owner).status_code == 202


def test_status_reports_set_status_last_seen_and_reason(client: TestClient, owner: dict[str, str],
                                                        home: dict[str, str], capsys: pytest.CaptureFixture[str]) -> None:
    cam = make_camera(client, owner, home["id"])
    machine = machine_token(capsys, home["id"])
    report = client.post(f"{API}/machine/status", headers=machine,
                         json={"cameras": [{"camera_id": cam["id"], "health": "ok"},
                                           {"camera_id": "00000000-0000-0000-0000-000000000000", "health": "ok"}]})
    assert report.json() == {"updated": 1, "ignored": 1}
    online = client.get(f"{API}/cameras/{cam['id']}", headers=owner).json()
    assert online["status"] == "online" and online["last_seen_at"] and online["error_reason"] is None
    assert online["ai_active"] is False  # no machine reports AI yet, so the API never claims it runs
    clock.advance(timedelta(minutes=3))
    client.post(f"{API}/machine/status", headers=machine, json={"cameras": [{"camera_id": cam["id"],
                                                                             "health": "no_response"}]})
    offline = client.get(f"{API}/cameras/{cam['id']}", headers=owner).json()
    assert offline["status"] == "offline" and offline["error_reason"] == "no_response"
    assert offline["last_seen_at"] == online["last_seen_at"]  # last time video was received


def test_connection_change_applies_only_after_a_passing_test(client: TestClient, owner: dict[str, str],
                                                             home: dict[str, str],
                                                             capsys: pytest.CaptureFixture[str]) -> None:
    cam = make_camera(client, owner, home["id"])
    machine = machine_token(capsys, home["id"])
    url = f"{API}/cameras/{cam['id']}/connection-change"
    new = {"rtsp_url": "rtsp://192.168.1.99/new", "username": "new-user", "password": "new-pass-1"}
    assert client.post(url, headers=owner, json=new).json()["connection_change"]["status"] == "pending"
    assert client.post(url, headers=owner, json=new).status_code == 409
    job = client.get(f"{API}/machine/jobs", headers=machine).json()["items"][0]
    assert job["kind"] == "connection_change" and job["rtsp_url"] == "rtsp://192.168.1.99/new"
    client.post(f"{API}/machine/jobs/{job['id']}/result", headers=machine, json={"health": "no_response"})
    rejected = client.get(f"{API}/cameras/{cam['id']}", headers=owner).json()["connection_change"]
    assert rejected["status"] == "rejected" and "current connection details were kept" in rejected["message"]
    # The old details are still the ones in use.
    assert client.get(f"{API}/machine/cameras", headers=machine).json()["items"][0]["rtsp_url"] == CAMERA_SECRET_URL

    client.post(url, headers=owner, json=new)
    job = client.get(f"{API}/machine/jobs", headers=machine).json()["items"][0]
    client.post(f"{API}/machine/jobs/{job['id']}/result", headers=machine, json={"health": "ok"})
    applied = client.get(f"{API}/cameras/{cam['id']}", headers=owner).json()
    assert applied["connection_change"]["status"] == "applied" and applied["status"] == "online"
    assert client.get(f"{API}/machine/cameras", headers=machine).json()["items"][0]["rtsp_url"] == new["rtsp_url"]


def test_rejected_candidate_details_are_deleted(client: TestClient, owner: dict[str, str], home: dict[str, str],
                                                capsys: pytest.CaptureFixture[str], db: Session) -> None:
    cam = make_camera(client, owner, home["id"])
    machine = machine_token(capsys, home["id"])
    client.post(f"{API}/cameras/{cam['id']}/connection-change", headers=owner,
                json={"rtsp_url": "rtsp://192.168.1.99/new", "username": "u", "password": "p"})
    job = client.get(f"{API}/machine/jobs", headers=machine).json()["items"][0]
    client.post(f"{API}/machine/jobs/{job['id']}/result", headers=machine, json={"health": "auth_failed"})
    left = db.execute(text("SELECT count(*) FROM camera_jobs WHERE candidate_password_enc IS NOT NULL")).scalar_one()
    assert left == 0
