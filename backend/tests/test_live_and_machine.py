"""LM-01/LM-04 live-view tokens (5 minutes, one camera, property check) and machine authentication."""

import hashlib
import hmac
import uuid
from datetime import timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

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


VIDEO = "https://home-video.example.ts.net"


def video_from(client: TestClient, machine: dict[str, str], url: str | None = VIDEO) -> None:
    body = {"cameras": []} | ({"viewing_url": url} if url else {})
    res = client.post(f"{API}/machine/status", headers=machine, json=body)
    assert res.status_code == 200, res.text


def session(client: TestClient, owner: dict[str, str], camera_id: str) -> dict[str, str]:
    res = client.post(f"{API}/cameras/{camera_id}/stream-session", headers=owner)
    assert res.status_code == 200, res.text
    return dict(res.json())


def access(client: TestClient, machine: dict[str, str], token: str, camera_id: str) -> dict[str, Any]:
    res = client.post(f"{API}/machine/stream-access", headers=machine, json={"token": token, "camera_id": camera_id})
    assert res.status_code == 200, res.text
    return dict(res.json())


INVALID = {"allowed": False, "reason": "invalid", "expires_in": 0, "viewer": None}


def test_stream_session_is_a_5_minute_token_without_camera_secrets(client: TestClient, setup) -> None:  # type: ignore[no-untyped-def]
    owner, _, front, _, machine = setup
    video_from(client, machine)
    s = session(client, owner, front["id"])
    assert s["expires_in"] == 300 and s["protocol"] == "hls" and s["problem"] is None
    assert s["gateway_url"] == f"{VIDEO}/cameras/{front['id']}"
    assert "rtsp" not in str(s).lower() and "192.168" not in str(s)
    first = access(client, machine, s["token"], front["id"])
    assert first["allowed"] and first["reason"] is None and 295 <= first["expires_in"] <= 300
    # A renewed token is the same viewer, so nobody counts twice.
    assert access(client, machine, session(client, owner, front["id"])["token"], front["id"])["viewer"] == first["viewer"]
    clock.advance(timedelta(minutes=5, seconds=1))
    assert access(client, machine, s["token"], front["id"]) == INVALID


def test_the_machine_can_check_the_signature_itself(client: TestClient, setup) -> None:  # type: ignore[no-untyped-def]
    """The service in /onprem does exactly this, with nothing but its machine token."""
    owner, _, front, _, machine = setup
    video_from(client, machine)
    value, _, signature = session(client, owner, front["id"])["token"].partition(".")
    key = hashlib.sha256(machine["Authorization"].removeprefix("Bearer ").encode()).hexdigest().encode()
    assert hmac.new(key, f"live:{front['id']}:{value}".encode(), hashlib.sha256).hexdigest()[:32] == signature


def test_a_token_opens_only_its_own_camera(client: TestClient, setup,  # type: ignore[no-untyped-def]
                                           capsys: pytest.CaptureFixture[str]) -> None:
    owner, _, front, back, machine = setup
    video_from(client, machine)
    token = session(client, owner, front["id"])["token"]
    for wrong in (back["id"], str(uuid.uuid4()), "nonsense", ""):
        assert access(client, machine, token, wrong) == INVALID
    for made_up in ("", "x", token[:-1], token + "x"):
        assert access(client, machine, made_up, front["id"]) == INVALID
    # The machine of another property learns nothing about this camera.
    other = machine_token(capsys, make_property(client, owner, "Parents' house")["id"])
    assert access(client, other, token, front["id"]) == INVALID
    url, body = f"{API}/machine/stream-access", {"token": token, "camera_id": front["id"]}
    assert client.post(url, json=body).status_code == client.post(url, json=body, headers=owner).status_code == 401


def test_without_a_video_address_there_is_a_clear_reason(client: TestClient, setup) -> None:  # type: ignore[no-untyped-def]
    """Right after the deploy: the service of part 1 still runs and does not know the new field."""
    owner, _, front, _, machine = setup
    def problem() -> str | None:
        s = session(client, owner, front["id"])
        assert s["protocol"] == "hls"  # never "mock", which would play a demo picture
        assert (s["token"] == s["gateway_url"] == "") == (s["problem"] is not None)
        return s["problem"]
    assert problem() == "no_video_address"
    video_from(client, machine)
    assert problem() is None
    clock.advance(timedelta(minutes=2, seconds=1))  # the laptop is off
    assert problem() == "machine_offline"
    video_from(client, machine)
    assert problem() is None
    video_from(client, machine, None)  # Tailscale was switched off
    assert problem() == "no_video_address"


def test_a_property_without_a_machine(client: TestClient, homeowner: Account) -> None:
    owner = login(client, homeowner)
    camera = make_camera(client, owner, make_property(client, owner)["id"])
    assert session(client, owner, camera["id"])["problem"] == "machine_offline"


def test_the_machine_that_reported_last_sends_the_video(client: TestClient, setup,  # type: ignore[no-untyped-def]
                                                        capsys: pytest.CaptureFixture[str]) -> None:
    owner, home, front, _, first = setup
    second = machine_token(capsys, home["id"])
    other_home = make_property(client, owner, "Parents' house")
    other = machine_token(capsys, other_home["id"])
    def host() -> str:
        return session(client, owner, front["id"])["gateway_url"].removeprefix("https://").split("/")[0]
    for machine, name in ((first, "one"), (second, "two"), (first, "one")):
        clock.advance(timedelta(seconds=5))
        video_from(client, machine, f"https://{name}.example.ts.net")
        video_from(client, other, "https://other-home.example.ts.net")  # never used for this property
        assert host() == f"{name}.example.ts.net"
    clock.advance(timedelta(seconds=5))
    video_from(client, second, None)  # it reports, but has no video: the other one still has
    assert host() == "one.example.ts.net"


@pytest.mark.parametrize("url", [
    "http://home.example.ts.net", "home.example.ts.net", "https://", "https://localhost", "https://192.168.1.5",
    "https://[::1]", "https://user:pw@home.example.ts.net", "https://home.example.ts.net/", "https://home.example.ts.net/x",
    "https://home.example.ts.net?x=1", "https://home.example.ts.net#x", "https://home.example.ts.net\n", "https://a..b.net",
    "https://-a.example.net", "https://home.example.ts.net:0", "https://home.example.ts.net:123456", "javascript:alert(1)",
    "https://" + "a." * 120 + "net", "https://h\u00f6me.example.net", ""])
def test_only_valid_video_addresses(client: TestClient, setup, url: str) -> None:  # type: ignore[no-untyped-def]
    owner, _, front, _, machine = setup
    video_from(client, machine, "https://good.example.ts.net:8443")
    res = client.post(f"{API}/machine/status", headers=machine, json={"cameras": [], "viewing_url": url})
    assert res.status_code == 422
    assert session(client, owner, front["id"])["gateway_url"].startswith("https://good.example.ts.net:8443/")


def test_privacy_mode_stops_live_view(client: TestClient, setup) -> None:  # type: ignore[no-untyped-def]
    owner, _, front, _, machine = setup
    video_from(client, machine)
    token = session(client, owner, front["id"])["token"]
    client.post(f"{API}/cameras/{front['id']}/privacy", headers=owner, json={"enabled": True})
    assert access(client, machine, token, front["id"]) == INVALID | {"reason": "privacy"}
    res = client.post(f"{API}/cameras/{front['id']}/stream-session", headers=owner)
    assert res.status_code == 409 and res.json()["error"]["code"] == "PRIVACY_MODE"


def test_tokens_stop_working_when_the_viewer_loses_access(client: TestClient, setup, admin: Account,  # type: ignore[no-untyped-def]
                                                          homeowner: Account) -> None:
    owner, _, front, _, machine = setup
    video_from(client, machine)
    token = session(client, owner, front["id"])["token"]
    client.post(f"{API}/admin/homeowners/{homeowner.id}/deactivate", headers=login(client, admin))
    assert access(client, machine, token, front["id"]) == INVALID


def test_sign_out_ends_only_the_tokens_of_that_browser(client: TestClient, setup, homeowner: Account,  # type: ignore[no-untyped-def]
                                                       db: Session) -> None:
    owner, _, front, _, machine = setup
    video_from(client, machine)
    phone = login(client, homeowner)
    client.cookies.clear()  # two devices do not share the refresh cookie
    here, there = (session(client, who, front["id"])["token"] for who in (owner, phone))
    viewers = {access(client, machine, t, front["id"])["viewer"] for t in (here, there)}
    assert len(viewers) == 2 and None not in viewers
    assert client.post(f"{API}/auth/logout", headers=owner).status_code == 204
    assert access(client, machine, here, front["id"]) == INVALID
    assert access(client, machine, there, front["id"])["allowed"]
    # A token of the old API (no sign-in known) opens nothing.
    db.execute(text("UPDATE stream_tokens SET session_id = NULL"))
    db.commit()
    assert access(client, machine, there, front["id"]) == INVALID


def test_logout_does_not_leak_other_peoples_streams(client: TestClient, setup, other_homeowner: Account) -> None:  # type: ignore[no-untyped-def]
    _, _, front, _, _ = setup
    res = client.post(f"{API}/cameras/{front['id']}/stream-session", headers=login(client, other_homeowner))
    assert res.status_code == 404


def test_the_machine_learns_which_website_may_play_video(client: TestClient, setup) -> None:  # type: ignore[no-untyped-def]
    assert client.get(f"{API}/machine/cameras", headers=setup[4]).json()["web_origin"] == "http://localhost:3000"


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


def report(client: TestClient, machine: dict[str, str], *cameras: dict[str, str]) -> None:
    res = client.post(f"{API}/machine/status", headers=machine, json={"cameras": list(cameras)})
    assert res.status_code == 200, res.text


def test_a_camera_that_does_not_send_h264(client: TestClient, setup) -> None:  # type: ignore[no-untyped-def]
    owner, _, front, _, machine = setup
    url = f"{API}/cameras/{front['id']}"
    seen = client.get(url, headers=owner).json()["last_seen_at"]
    clock.advance(timedelta(seconds=30))
    report(client, machine, {"camera_id": front["id"], "health": "no_response", "unsupported_codec": "H.265"})
    cam = client.get(url, headers=owner).json()
    # error_reason keeps its four known values: released mobile apps cannot show another one.
    assert (cam["status"], cam["error_reason"], cam["unsupported_codec"]) == ("error", None, "H.265")
    assert cam["last_seen_at"] == seen
    clock.advance(timedelta(minutes=3))  # an old report is not true any more
    cam = client.get(url, headers=owner).json()
    assert (cam["status"], cam["error_reason"], cam["unsupported_codec"]) == ("offline", "machine_offline", None)
    for health, status in (("ok", "online"), ("auth_failed", "error"), ("no_response", "offline")):
        report(client, machine, {"camera_id": front["id"], "health": "no_response", "unsupported_codec": "H.265"})
        report(client, machine, {"camera_id": front["id"], "health": health})
        cam = client.get(url, headers=owner).json()
        assert (cam["status"], cam["unsupported_codec"]) == (status, None)


@pytest.mark.parametrize("codec", ["", "x" * 21, "<b>H.265</b>", "H.265\n", "rtsp://10.0.0.1"])
def test_the_video_format_is_checked(client: TestClient, setup, codec: str) -> None:  # type: ignore[no-untyped-def]
    _, _, front, _, machine = setup
    res = client.post(f"{API}/machine/status", headers=machine, json={"cameras": [
        {"camera_id": front["id"], "health": "no_response", "unsupported_codec": codec}]})
    assert res.status_code == 422


def test_connection_test_names_the_wrong_video_format(client: TestClient, setup) -> None:  # type: ignore[no-untyped-def]
    owner, _, front, _, machine = setup
    url = f"{API}/cameras/{front['id']}"
    new = {"rtsp_url": "rtsp://192.168.1.99/s1", "username": "u2", "password": "p2"}
    for path, body, key in (("test", None, "last_test"), ("connection-change", new, "connection_change")):
        assert client.post(f"{url}/{path}", headers=owner, json=body).status_code == 202
        [job] = client.get(f"{API}/machine/jobs", headers=machine).json()["items"]
        assert client.post(f"{API}/machine/jobs/{job['id']}/result", headers=machine, json={
            "health": "no_response", "unsupported_codec": "H.265"}).status_code == 204
        message = client.get(url, headers=owner).json()[key]["message"]
        assert "it sends H.265 video. Change the video format to H.264" in message
    # The rejected details did not replace the old ones.
    cameras = client.get(f"{API}/machine/cameras", headers=machine).json()["items"]
    assert next(c for c in cameras if c["id"] == front["id"])["rtsp_url"] == "rtsp://192.168.1.20/s1"


def test_no_connection_test_in_privacy_mode(client: TestClient, setup) -> None:  # type: ignore[no-untyped-def]
    owner, _, front, _, machine = setup
    url = f"{API}/cameras/{front['id']}"
    client.post(f"{url}/privacy", headers=owner, json={"enabled": True})
    client.post(f"{url}/test", headers=owner)
    client.post(f"{url}/connection-change", headers=owner,
                json={"rtsp_url": "rtsp://192.168.1.99/s1", "username": "u2", "password": "p2"})
    assert client.get(f"{API}/machine/jobs", headers=machine).json()["items"] == []
    cam = client.get(url, headers=owner).json()
    assert cam["last_test"]["status"] == "failed" and "Privacy mode is on" in cam["last_test"]["message"]
    assert cam["connection_change"]["status"] == "rejected" and "Privacy mode is on" in cam["connection_change"]["message"]


def test_a_camera_in_privacy_mode_is_not_the_machines_fault(client: TestClient, setup) -> None:  # type: ignore[no-untyped-def]
    """The machine leaves it out of its reports. That must not look like a machine that is switched off."""
    owner, _, front, back, machine = setup
    client.post(f"{API}/cameras/{front['id']}/privacy", headers=owner, json={"enabled": True})
    for _ in range(3):
        clock.advance(timedelta(minutes=1))
        report(client, machine)
    def reason(camera: dict[str, str]) -> str | None:
        return client.get(f"{API}/cameras/{camera['id']}", headers=owner).json()["error_reason"]  # type: ignore[no-any-return]
    assert reason(front) is None
    assert reason(back) == "machine_offline"  # not in privacy mode and not reported: unknown
