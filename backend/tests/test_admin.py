"""UP-02 Homeowner accounts, UP-03 role checks, UP-06 settings, UP-09 reactivate, UP-10 2FA reset, audit log."""

import pyotp
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from tests.conftest import API, Account, link_token, login, make_user, outbox_link
from tests.fake_supabase import FakeSupabase

ADMIN_ROUTES = [
    ("GET", "/admin/homeowners"), ("POST", "/admin/homeowners"), ("GET", "/admin/homeowners/x"),
    ("PATCH", "/admin/homeowners/x"), ("POST", "/admin/homeowners/x/deactivate"),
    ("POST", "/admin/homeowners/x/reactivate"), ("POST", "/admin/homeowners/x/reset-2fa"),
    ("POST", "/admin/homeowners/x/send-password-link"), ("GET", "/admin/audit-log"),
    ("GET", "/admin/settings"), ("PATCH", "/admin/settings"),
]
HOMEOWNER_ROUTES = [
    ("GET", "/properties"), ("POST", "/properties"), ("GET", "/properties/x"), ("PATCH", "/properties/x"),
    ("GET", "/cameras"), ("POST", "/cameras"), ("GET", "/cameras/x"), ("PATCH", "/cameras/x"),
    ("DELETE", "/cameras/x"), ("POST", "/cameras/x/test"), ("POST", "/cameras/x/connection-change"),
    ("PUT", "/cameras/x/ai-features"), ("POST", "/cameras/x/privacy"), ("POST", "/cameras/x/stream-session"),
    ("GET", "/evidence/x/view-url"),
]


@pytest.mark.parametrize(("method", "path"), ADMIN_ROUTES)
def test_admin_routes_refuse_homeowners_and_anonymous(client: TestClient, homeowner: Account,
                                                      method: str, path: str) -> None:
    assert client.request(method, f"{API}{path}", json={}).status_code == 401
    res = client.request(method, f"{API}{path}", headers=login(client, homeowner), json={})
    assert res.status_code == 403 and res.json()["error"]["code"] == "FORBIDDEN"


@pytest.mark.parametrize(("method", "path"), HOMEOWNER_ROUTES)
def test_homeowner_routes_refuse_administrators_and_anonymous(client: TestClient, admin: Account,
                                                              method: str, path: str) -> None:
    assert client.request(method, f"{API}{path}", json={}).status_code == 401
    assert client.request(method, f"{API}{path}", headers=login(client, admin), json={}).status_code == 403


def create(client: TestClient, headers: dict[str, str], email: str = "new.owner@example.com"):  # type: ignore[no-untyped-def]
    return client.post(f"{API}/admin/homeowners", headers=headers,
                       json={"full_name": "New Owner", "email": email, "phone": "+92 300 7654321"})


def test_create_homeowner_invites_through_supabase_and_emails_a_set_password_link(
        client: TestClient, admin: Account, supabase: FakeSupabase, db: Session) -> None:
    headers = login(client, admin)
    res = create(client, headers, "  New.Owner@Example.com ")
    assert res.status_code == 201
    body = res.json()
    assert body["status"] == "invited" and body["email"] == "new.owner@example.com" and body["locked_until"] is None
    assert "generate_link:invite" in supabase.calls
    assert supabase.by_email("new.owner@example.com") is not None
    link = outbox_link(db, "new.owner@example.com")
    assert link.startswith("http://localhost:3000/set-password?token=")
    token = link_token(link)
    assert client.post(f"{API}/auth/password/verify", json={"token": token}).json() == {
        "purpose": "set", "email": "new.owner@example.com"}
    assert client.post(f"{API}/auth/password/reset", json={"token": token, "new_password": "MyHome123"}).status_code == 204
    owner = Account(body["id"], "new.owner@example.com", "MyHome123", "Homeowner")
    me = client.get(f"{API}/me", headers=login(client, owner)).json()
    assert me["user"]["status"] == "active"
    audit = client.get(f"{API}/admin/audit-log", headers=headers, params={"target_id": body["id"]}).json()
    assert [e["action"] for e in audit["items"]] == ["homeowner.created"]
    assert audit["items"][0]["actor_name"] == "Platform Administrator"


def test_create_homeowner_validation_and_duplicate_email(client: TestClient, admin: Account,
                                                         homeowner: Account) -> None:
    headers = login(client, admin)
    bad = client.post(f"{API}/admin/homeowners", headers=headers,
                      json={"full_name": "X", "email": "nope", "phone": "abc"})
    assert bad.status_code == 422
    assert bad.json()["error"]["details"]["fields"] == {
        "full_name": "Enter the full name (at least 2 characters).",
        "email": "Enter a valid email address.",
        "phone": "Enter a valid phone number, e.g. +92 300 1234567.",
    }
    dup = create(client, headers, homeowner.email.upper())
    assert dup.status_code == 409 and dup.json()["error"]["code"] == "EMAIL_TAKEN"


def test_list_search_filter_and_pages(client: TestClient, admin: Account, supabase: FakeSupabase) -> None:
    for i in range(22):
        make_user(supabase, email=f"owner{i:02d}@example.com", name=f"Owner {i:02d}")
    make_user(supabase, email="zainab@example.com", name="Zainab Ali", status="deactivated")
    headers = login(client, admin)
    first = client.get(f"{API}/admin/homeowners", headers=headers).json()
    assert first["total"] == 23 and len(first["items"]) == 20 and first["page_size"] == 20
    assert len(client.get(f"{API}/admin/homeowners", headers=headers, params={"page": 2}).json()["items"]) == 3
    found = client.get(f"{API}/admin/homeowners", headers=headers, params={"search": "ZAIN"}).json()
    assert [h["email"] for h in found["items"]] == ["zainab@example.com"]
    off = client.get(f"{API}/admin/homeowners", headers=headers, params={"status": "deactivated"}).json()
    assert off["total"] == 1
    # Administrators are not listed as Homeowners.
    assert all(h["role"] == "Homeowner" for h in first["items"])
    assert client.get(f"{API}/admin/homeowners", headers=headers, params={"search": "100%_"}).json()["total"] == 0


def test_update_homeowner_is_audited_and_email_changes_in_supabase(
        client: TestClient, admin: Account, homeowner: Account, supabase: FakeSupabase) -> None:
    headers = login(client, admin)
    res = client.patch(f"{API}/admin/homeowners/{homeowner.id}", headers=headers,
                       json={"email": "ayesha.k@example.com", "phone": "+92 300 1234567"})
    assert res.status_code == 200 and res.json()["email"] == "ayesha.k@example.com"
    assert supabase.users[homeowner.id].email == "ayesha.k@example.com"
    entry = client.get(f"{API}/admin/audit-log", headers=headers).json()["items"][0]
    assert entry["action"] == "homeowner.updated"
    assert entry["details"] == {"email": {"from": "ayesha@example.com", "to": "ayesha.k@example.com"}}


def test_admin_cannot_manage_administrators_through_homeowner_routes(client: TestClient, admin: Account) -> None:
    res = client.get(f"{API}/admin/homeowners/{admin.id}", headers=login(client, admin))
    assert res.status_code == 404


def test_deactivate_ends_sessions_and_links_and_reactivate_restores(
        client: TestClient, admin: Account, homeowner: Account, supabase: FakeSupabase, db: Session) -> None:
    owner_headers = login(client, homeowner)
    client.post(f"{API}/auth/password/forgot", json={"email": homeowner.email})
    token = link_token(outbox_link(db, homeowner.email))
    headers = login(client, admin)
    res = client.post(f"{API}/admin/homeowners/{homeowner.id}/deactivate", headers=headers)
    assert res.status_code == 200 and res.json()["status"] == "deactivated"
    assert supabase.users[homeowner.id].banned is True
    assert client.get(f"{API}/me", headers=owner_headers).status_code == 401
    assert client.post(f"{API}/auth/password/verify", json={"token": token}).status_code in (400, 410)
    assert client.post(f"{API}/admin/homeowners/{homeowner.id}/deactivate", headers=headers).status_code == 409
    login_res = client.post(f"{API}/auth/login", json={"email": homeowner.email, "password": homeowner.password})
    assert login_res.status_code == 403

    back = client.post(f"{API}/admin/homeowners/{homeowner.id}/reactivate", headers=headers)
    assert back.status_code == 200 and back.json()["status"] == "active"
    assert supabase.users[homeowner.id].banned is False
    assert client.post(f"{API}/auth/login", json={"email": homeowner.email,
                                                   "password": homeowner.password}).status_code == 200
    actions = [e["action"] for e in client.get(f"{API}/admin/audit-log", headers=headers).json()["items"]]
    assert actions[:2] == ["homeowner.reactivated", "homeowner.deactivated"]


def test_reactivating_someone_who_never_set_a_password_goes_back_to_invited(
        client: TestClient, admin: Account) -> None:
    headers = login(client, admin)
    new = create(client, headers).json()
    client.post(f"{API}/admin/homeowners/{new['id']}/deactivate", headers=headers)
    back = client.post(f"{API}/admin/homeowners/{new['id']}/reactivate", headers=headers)
    assert back.json()["status"] == "invited"
    assert client.post(f"{API}/admin/homeowners/{new['id']}/reactivate", headers=headers).status_code == 409


def test_reactivate_clears_a_lockout(client: TestClient, admin: Account, homeowner: Account) -> None:
    for _ in range(5):
        client.post(f"{API}/auth/login", json={"email": homeowner.email, "password": "Wrong1234"})
    headers = login(client, admin)
    client.post(f"{API}/admin/homeowners/{homeowner.id}/deactivate", headers=headers)
    res = client.post(f"{API}/admin/homeowners/{homeowner.id}/reactivate", headers=headers)
    assert res.json()["locked_until"] is None
    assert client.post(f"{API}/auth/login", json={"email": homeowner.email,
                                                   "password": homeowner.password}).status_code == 200


def test_admin_resets_a_homeowners_2fa(client: TestClient, admin: Account, homeowner: Account,
                                       supabase: FakeSupabase) -> None:
    owner = login(client, homeowner)
    secret = client.post(f"{API}/me/totp/setup", headers=owner).json()["secret"]
    client.post(f"{API}/me/totp/enable", headers=owner, json={"code": pyotp.TOTP(secret).now()})
    headers = login(client, admin)
    res = client.post(f"{API}/admin/homeowners/{homeowner.id}/reset-2fa", headers=headers)
    assert res.status_code == 200 and res.json()["totp_enabled"] is False
    assert supabase.users[homeowner.id].factors == {}
    # Password-only sign-in again.
    assert client.post(f"{API}/auth/login", json={"email": homeowner.email,
                                                   "password": homeowner.password}).json()["status"] == "ok"
    assert client.post(f"{API}/admin/homeowners/{homeowner.id}/reset-2fa", headers=headers).status_code == 409
    entry = client.get(f"{API}/admin/audit-log", headers=headers).json()["items"][0]
    assert entry["action"] == "homeowner.2fa_reset"


def test_resend_set_password_link_only_while_invited(client: TestClient, admin: Account, homeowner: Account,
                                                     db: Session) -> None:
    headers = login(client, admin)
    new = create(client, headers).json()
    first = link_token(outbox_link(db, new["email"]))
    assert client.post(f"{API}/admin/homeowners/{new['id']}/send-password-link", headers=headers).status_code == 204
    second = link_token(outbox_link(db, new["email"]))
    assert first != second
    assert client.post(f"{API}/auth/password/verify", json={"token": first}).status_code == 410
    assert client.post(f"{API}/auth/password/reset",
                       json={"token": second, "new_password": "MyHome123"}).status_code == 204
    res = client.post(f"{API}/admin/homeowners/{homeowner.id}/send-password-link", headers=headers)
    assert res.status_code == 409


def test_platform_settings_ranges_and_audit(client: TestClient, admin: Account, homeowner: Account) -> None:
    headers = login(client, admin)
    assert client.get(f"{API}/admin/settings", headers=headers).json()["retention_days"] == 30
    for field, value, message in (
        ("retention_days", 6, "Enter a whole number from 7 to 90 days."),
        ("retention_days", 91, "Enter a whole number from 7 to 90 days."),
        ("session_idle_timeout_minutes", 14, "Enter a whole number from 15 to 120 minutes."),
        ("alert_cooldown_minutes", 31, "Enter a whole number from 1 to 30 minutes."),
        ("alert_cooldown_minutes", 2.5, "Enter a whole number from 1 to 30 minutes."),
    ):
        res = client.patch(f"{API}/admin/settings", headers=headers, json={field: value})
        assert res.status_code == 422 and res.json()["error"]["details"]["fields"][field] == message
    assert client.patch(f"{API}/admin/settings", headers=headers, json={"other": 1}).status_code == 422
    res = client.patch(f"{API}/admin/settings", headers=headers,
                       json={"retention_days": "45", "session_idle_timeout_minutes": 60, "alert_cooldown_minutes": 5})
    assert res.status_code == 200
    assert res.json()["retention_days"] == 45 and res.json()["updated_by_name"] == "Platform Administrator"
    entry = client.get(f"{API}/admin/audit-log", headers=headers).json()["items"][0]
    assert entry["action"] == "settings.updated"
    assert entry["details"] == {"retention_days": {"from": 30, "to": 45},
                                "session_idle_timeout_minutes": {"from": 30, "to": 60}}
    # The idle timeout reaches users on their next page load (GET /me).
    assert client.get(f"{API}/me", headers=login(client, homeowner)).json()["session_idle_timeout_minutes"] == 60
