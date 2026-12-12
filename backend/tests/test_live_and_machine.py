"""LM-01/LM-04 live-view tokens (5 minutes, one camera, property check) and machine authentication."""

from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from app import clock
from tests.conftest import API, Account, login, make_camera, make_property
from tests.test_cameras import machine_token


@pytest.fixture
def setup(client: TestClient, homeowner: Account,  # type: ignore[no-untyped-def]
          capsys: pytest.CaptureFixture[str]):
    owner = login(client, homeowner)
    home = make_property(client, owner)
    front = make_camera(client, owner, home["id"], "Front gate", "rtsp://192.168.1.20/s1")
    back = make_camera(client, owner, home["id"], "Backyard", "rtsp://192.168.1.21/s1")
    machine = machine_token(capsys, home["id"])
    client.post(f"{API}/machine/status", headers=machine, json={"cameras": [
        {"camera_id": front["id"], "health": "ok"}, {"camera_id": back["id"], "health": "no_response"}]})
    return owner, home, front, back, machine


def session(client: TestClient, owner: dict[str, str], camera_id: str) -> dict[str, str]:
    res = client.post(f"{API}/cameras/{camera_id}/stream-session", headers=owner)
    assert res.status_code == 200, res.text
    return dict(res.json())


def gateway(client: TestClient, s: dict[str, str], camera_id: str | None = None):  # type: ignore[no-untyped-def]
    url = s["gateway_url"] if camera_id is None else s["gateway_url"].rsplit("/", 1)[0] + f"/{camera_id}"
    return client.get(f"{url}/session", headers={"Authorization": f"Bearer {s['token']}"})


def test_stream_session_is_a_5_minute_token_without_camera_secrets(client: TestClient, setup) -> None:  # type: ignore[no-untyped-def]
    owner, _, front, _, _ = setup
    s = session(client, owner, front["id"])
    assert s["expires_in"] == 300 and s["protocol"] == "mock"
    # Only a path: the browser reaches it through its own API address, never the backend's host.
    assert s["gateway_url"] == f"/api/v1/gateway/test-pattern/{front['id']}"
    assert "rtsp" not in str(s).lower()
    assert gateway(client, s).json() == {"state": "live"}
    clock.advance(timedelta(minutes=5, seconds=1))
    expired = gateway(client, s)
    assert expired.status_code == 401 and expired.json()["error"]["code"] == "STREAM_TOKEN_INVALID"


def test_a_token_opens_only_its_own_camera(client: TestClient, setup) -> None:  # type: ignore[no-untyped-def]
    owner, _, front, back, _ = setup
    s = session(client, owner, front["id"])
    assert gateway(client, s, back["id"]).status_code == 401
    assert gateway(client, session(client, owner, back["id"])).json() == {"state": "offline"}
    assert client.get(f"{s['gateway_url']}/session").status_code == 401


def test_privacy_mode_stops_live_view(client: TestClient, setup) -> None:  # type: ignore[no-untyped-def]
    owner, _, front, _, _ = setup
    s = session(client, owner, front["id"])
    client.post(f"{API}/cameras/{front['id']}/privacy", headers=owner, json={"enabled": True})
    assert gateway(client, s).status_code == 403
    res = client.post(f"{API}/cameras/{front['id']}/stream-session", headers=owner)
    assert res.status_code == 409 and res.json()["error"]["code"] == "PRIVACY_MODE"


def test_tokens_stop_working_when_the_viewer_loses_access(client: TestClient, setup, admin: Account,  # type: ignore[no-untyped-def]
                                                          homeowner: Account) -> None:
    owner, _, front, _, _ = setup
    s = session(client, owner, front["id"])
    client.post(f"{API}/admin/homeowners/{homeowner.id}/deactivate", headers=login(client, admin))
    assert gateway(client, s).status_code == 401


def test_logout_does_not_leak_other_peoples_streams(client: TestClient, setup, other_homeowner: Account) -> None:  # type: ignore[no-untyped-def]
    _, _, front, _, _ = setup
    res = client.post(f"{API}/cameras/{front['id']}/stream-session", headers=login(client, other_homeowner))
    assert res.status_code == 404


def test_machine_needs_its_token_and_sees_only_its_property(client: TestClient, setup, homeowner: Account,  # type: ignore[no-untyped-def]
                                                            capsys: pytest.CaptureFixture[str]) -> None:
    owner, _, front, _, machine = setup
    assert client.get(f"{API}/machine/cameras").status_code == 401
    assert client.get(f"{API}/machine/cameras", headers={"Authorization": "Bearer wrong"}).status_code == 401
    # A user's session token is not a machine token.
    assert client.get(f"{API}/machine/cameras", headers=owner).status_code == 401
    other_home = make_property(client, owner, "Parents' house")
    other_cam = make_camera(client, owner, other_home["id"], "Door", "rtsp://10.1.1.1/x")
    other_machine = machine_token(capsys, other_home["id"])
    names = [c["name"] for c in client.get(f"{API}/machine/cameras", headers=other_machine).json()["items"]]
    assert names == ["Door"]
    res = client.post(f"{API}/machine/status", headers=other_machine,
                      json={"cameras": [{"camera_id": front["id"], "health": "auth_failed"}]})
    assert res.json() == {"updated": 0, "ignored": 1}
    assert client.get(f"{API}/cameras/{front['id']}", headers=owner).json()["status"] == "online"
    assert client.post(f"{API}/machine/evidence/upload-url", headers=machine, json={
        "camera_id": other_cam["id"], "kind": "snapshot", "content_type": "image/jpeg"}).status_code == 404
