"""Project security rule: web and mobile clients NEVER receive RTSP URLs or camera credentials,
in any response, error message or header. (Only the authenticated on-premises machine does.)"""

from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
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
from tests.fake_supabase import FakeSupabase
from tests.test_cameras import machine_token

SECRETS = (CAMERA_SECRET_URL, "192.168.77.123", "very-secret-stream", CAMERA_SECRET_USER, CAMERA_SECRET_PASSWORD,
           "rtsp://10.9.9.9", "new-secret-user", "new-secret-pass")


def test_credentials_never_appear_in_any_client_response(supabase: FakeSupabase, homeowner: Account,
                                                         admin: Account, other_homeowner: Account,
                                                         capsys: pytest.CaptureFixture[str]) -> None:
    seen: list[httpx.Response] = []

    def record(response: httpx.Response) -> None:
        response.read()
        if "/machine/" not in str(response.request.url):
            seen.append(response)

    client = TestClient(app, base_url="http://localhost:8000")
    client.event_hooks["response"] = [record]
    owner = login(client, homeowner)
    home = make_property(client, owner)
    cam = make_camera(client, owner, home["id"])
    cid = cam["id"]
    machine = machine_token(capsys, home["id"])

    # Every camera action, including the ones that fail.
    client.get(f"{API}/cameras", headers=owner)
    client.get(f"{API}/cameras/{cid}", headers=owner)
    client.patch(f"{API}/cameras/{cid}", headers=owner, json={"name": "Gate cam", "location_label": "Gate"})
    client.post(f"{API}/cameras", headers=owner, json={  # duplicate: the error names the camera only
        "property_id": home["id"], "name": "Copy", "rtsp_url": CAMERA_SECRET_URL,
        "username": CAMERA_SECRET_USER, "password": CAMERA_SECRET_PASSWORD})
    client.post(f"{API}/cameras", headers=owner, json={  # validation error must not echo the input
        "property_id": home["id"], "name": "X", "rtsp_url": f"rtsp://{CAMERA_SECRET_USER}:{CAMERA_SECRET_PASSWORD}@10.9.9.9/x",
        "username": "", "password": ""})
    client.post(f"{API}/cameras/{cid}/test", headers=owner)
    client.post(f"{API}/cameras/{cid}/connection-change", headers=owner,
                json={"rtsp_url": "rtsp://10.9.9.9/new", "username": "new-secret-user", "password": "new-secret-pass"})
    client.post(f"{API}/cameras/{cid}/connection-change", headers=owner,
                json={"rtsp_url": "rtsp://10.9.9.9/new", "username": "new-secret-user", "password": "new-secret-pass"})
    for job in client.get(f"{API}/machine/jobs", headers=machine).json()["items"]:
        client.post(f"{API}/machine/jobs/{job['id']}/result", headers=machine, json={"health": "ok"})
    client.get(f"{API}/cameras/{cid}", headers=owner)
    client.put(f"{API}/cameras/{cid}/ai-features", headers=owner, json={
        "person_tracking": False, "unauthorized_entry": True, "suspicious_activity": False, "fire_smoke": True})
    client.post(f"{API}/cameras/{cid}/privacy", headers=owner, json={"enabled": True})
    client.post(f"{API}/cameras/{cid}/stream-session", headers=owner)
    client.post(f"{API}/cameras/{cid}/privacy", headers=owner, json={"enabled": False})
    client.post(f"{API}/machine/status", headers=machine, json={"cameras": [], "viewing_url": "https://home.example.ts.net"})
    s = client.post(f"{API}/cameras/{cid}/stream-session", headers=owner).json()
    assert s["gateway_url"] == f"https://home.example.ts.net/cameras/{cid}"
    client.get(f"{API}/cameras/{cid}", headers=login(client, other_homeowner))
    admin_headers = login(client, admin)
    client.get(f"{API}/admin/audit-log", headers=admin_headers)
    client.get(f"{API}/admin/homeowners/{homeowner.id}", headers=admin_headers)
    client.get(f"{API}/me", headers=owner)

    assert len(seen) >= 20
    for response in seen:
        everything = response.text + str(dict(response.headers)) + str(response.request.url)
        for secret in SECRETS:
            assert secret not in everything, f"{secret!r} leaked by {response.request.method} {response.request.url}"


def _schema_props(spec: dict[str, Any], node: Any, seen: set[str]) -> set[str]:
    """All property names reachable from a schema."""
    names: set[str] = set()
    if isinstance(node, dict):
        ref = node.get("$ref")
        if isinstance(ref, str):
            name = ref.rsplit("/", 1)[-1]
            if name not in seen:
                seen.add(name)
                names |= _schema_props(spec, spec["components"]["schemas"][name], seen)
        names |= set((node.get("properties") or {}).keys())
        for value in node.values():
            names |= _schema_props(spec, value, seen)
    elif isinstance(node, list):
        for value in node:
            names |= _schema_props(spec, value, seen)
    return names


def test_no_client_response_schema_has_credential_fields() -> None:
    spec = app.openapi()
    for path, operations in spec["paths"].items():
        if path.startswith(f"{API}/machine/"):
            continue  # the on-premises machine, authenticated with its own token
        for operation in operations.values():
            props = _schema_props(spec, operation.get("responses", {}), set())
            assert not props & {"rtsp_url", "username", "password"}, path
