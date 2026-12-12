"""UP-05 profile and change password, UP-10 turning 2FA on and off, LM-06 live layout."""

import pyotp
from fastapi.testclient import TestClient

from tests.conftest import API, Account, login, totp_code
from tests.fake_supabase import FakeSupabase


def test_me_returns_user_preferences_and_idle_timeout(client: TestClient, homeowner: Account) -> None:
    body = client.get(f"{API}/me", headers=login(client, homeowner)).json()
    assert body["user"]["full_name"] == "Ayesha Khan"
    assert body["preferences"] == {"live_layout": "2x2"}
    assert body["session_idle_timeout_minutes"] == 30


def test_profile_update_name_and_phone(client: TestClient, homeowner: Account) -> None:
    headers = login(client, homeowner)
    res = client.patch(f"{API}/me", headers=headers, json={"full_name": "  Ayesha K  ", "phone": "+92 301 0000000"})
    assert res.status_code == 200
    assert res.json()["user"]["full_name"] == "Ayesha K" and res.json()["user"]["phone"] == "+92 301 0000000"


def test_users_cannot_change_their_own_email(client: TestClient, homeowner: Account) -> None:
    res = client.patch(f"{API}/me", headers=login(client, homeowner), json={"email": "new@example.com"})
    assert res.status_code == 422
    assert res.json()["error"]["details"]["fields"]["email"] == "Only an Administrator can change your email address."


def test_profile_validation_messages(client: TestClient, homeowner: Account, admin: Account) -> None:
    res = client.patch(f"{API}/me", headers=login(client, homeowner), json={"full_name": "A", "phone": ""})
    assert res.json()["error"]["details"]["fields"] == {
        "full_name": "Enter the full name (at least 2 characters).", "phone": "Enter a phone number."}
    # Phone is optional for an Administrator.
    assert client.patch(f"{API}/me", headers=login(client, admin), json={"phone": ""}).status_code == 200


def test_change_password_needs_the_current_password(client: TestClient, homeowner: Account) -> None:
    headers = login(client, homeowner)
    res = client.post(f"{API}/me/password", headers=headers,
                      json={"current_password": "Wrong1234", "new_password": "NewPass123"})
    assert res.status_code == 400 and res.json()["error"]["code"] == "INVALID_CURRENT_PASSWORD"
    same = client.post(f"{API}/me/password", headers=headers,
                       json={"current_password": homeowner.password, "new_password": homeowner.password})
    assert same.status_code == 422
    weak = client.post(f"{API}/me/password", headers=headers,
                       json={"current_password": homeowner.password, "new_password": "short"})
    assert weak.json()["error"]["details"]["fields"]["new_password"] == "Use at least 8 characters."


def test_change_password_keeps_this_session_and_ends_the_others(client: TestClient, homeowner: Account) -> None:
    other_device = login(client, homeowner)
    this_device = login(client, homeowner)
    res = client.post(f"{API}/me/password", headers=this_device,
                      json={"current_password": homeowner.password, "new_password": "NewPass123"})
    assert res.status_code == 204
    assert client.get(f"{API}/me", headers=this_device).status_code == 200
    assert client.get(f"{API}/me", headers=other_device).status_code == 401
    assert client.post(f"{API}/auth/login", json={"email": homeowner.email, "password": "NewPass123"}).status_code == 200


def test_two_factor_setup_enable_and_disable(client: TestClient, homeowner: Account, supabase: FakeSupabase) -> None:
    headers = login(client, homeowner)
    setup = client.post(f"{API}/me/totp/setup", headers=headers)
    assert setup.status_code == 200
    secret = setup.json()["secret"]
    assert setup.json()["otpauth_uri"].startswith("otpauth://totp/")
    # Not on until a code confirms it.
    assert client.get(f"{API}/me", headers=headers).json()["user"]["totp_enabled"] is False
    wrong = client.post(f"{API}/me/totp/enable", headers=headers, json={"code": "000000"})
    assert wrong.status_code == 400 and wrong.json()["error"]["code"] == "INVALID_TOTP_CODE"
    ok = client.post(f"{API}/me/totp/enable", headers=headers, json={"code": pyotp.TOTP(secret).now()})
    assert ok.status_code == 200 and ok.json()["user"]["totp_enabled"] is True
    assert client.post(f"{API}/me/totp/setup", headers=headers).status_code == 409

    bad = client.post(f"{API}/me/totp/disable", headers=headers,
                      json={"password": "Wrong1234", "code": totp_code(supabase, homeowner)})
    assert bad.status_code == 400 and "password" in bad.json()["error"]["details"]["fields"]
    bad_code = client.post(f"{API}/me/totp/disable", headers=headers,
                           json={"password": homeowner.password, "code": "123"})
    assert bad_code.status_code == 400 and "code" in bad_code.json()["error"]["details"]["fields"]
    off = client.post(f"{API}/me/totp/disable", headers=headers,
                      json={"password": homeowner.password, "code": totp_code(supabase, homeowner)})
    assert off.status_code == 200 and off.json()["user"]["totp_enabled"] is False
    assert supabase.users[homeowner.id].factors == {}


def test_restarting_setup_replaces_the_unconfirmed_factor(client: TestClient, homeowner: Account,
                                                          supabase: FakeSupabase) -> None:
    headers = login(client, homeowner)
    client.post(f"{API}/me/totp/setup", headers=headers)
    second = client.post(f"{API}/me/totp/setup", headers=headers).json()
    assert len(supabase.users[homeowner.id].factors) == 1
    ok = client.post(f"{API}/me/totp/enable", headers=headers, json={"code": pyotp.TOTP(second["secret"]).now()})
    assert ok.status_code == 200


def test_enable_without_setup_is_a_conflict(client: TestClient, homeowner: Account) -> None:
    res = client.post(f"{API}/me/totp/enable", headers=login(client, homeowner), json={"code": "123456"})
    assert res.status_code == 409


def test_administrators_can_use_2fa_too(client: TestClient, admin: Account) -> None:
    headers = login(client, admin)
    secret = client.post(f"{API}/me/totp/setup", headers=headers).json()["secret"]
    res = client.post(f"{API}/me/totp/enable", headers=headers, json={"code": pyotp.TOTP(secret).now()})
    assert res.status_code == 200 and res.json()["user"]["totp_enabled"] is True


def test_live_layout_preference(client: TestClient, homeowner: Account) -> None:
    headers = login(client, homeowner)
    assert client.patch(f"{API}/me/preferences", headers=headers, json={"live_layout": "3x3"}).status_code == 422
    res = client.patch(f"{API}/me/preferences", headers=headers, json={"live_layout": "1x1"})
    assert res.json()["preferences"] == {"live_layout": "1x1"}
    # Follows the user to the next login.
    assert client.get(f"{API}/me", headers=login(client, homeowner)).json()["preferences"]["live_layout"] == "1x1"
