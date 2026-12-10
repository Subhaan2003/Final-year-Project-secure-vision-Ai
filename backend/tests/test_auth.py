"""UP-01 login/logout and sessions, UP-08 lockout, UP-10 2FA sign-in step, UP-02 deactivated users."""

from datetime import timedelta

from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app import clock
from tests.conftest import API, Account, login, make_user, totp_code, wrong_code
from tests.fake_supabase import FakeSupabase


def sign_in(client: TestClient, email: str, password: str):  # type: ignore[no-untyped-def]
    return client.post(f"{API}/auth/login", json={"email": email, "password": password})


def test_login_returns_user_token_and_httponly_refresh_cookie(client: TestClient, homeowner: Account) -> None:
    res = sign_in(client, "  AYESHA@example.com ", homeowner.password)
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok" and body["token_type"] == "bearer" and body["expires_in"] == 900
    assert body["user"]["email"] == "ayesha@example.com" and body["user"]["role"] == "Homeowner"
    cookie = res.headers["set-cookie"]
    assert "sv_refresh=" in cookie and "HttpOnly" in cookie and "Path=/api/v1/auth" in cookie
    assert "samesite=lax" in cookie.lower()
    me = client.get(f"{API}/me", headers={"Authorization": f"Bearer {body['access_token']}"})
    assert me.status_code == 200 and me.json()["user"]["id"] == homeowner.id


def test_login_requires_email_and_password(client: TestClient) -> None:
    res = client.post(f"{API}/auth/login", json={"email": "", "password": ""})
    assert res.status_code == 422
    assert res.json()["error"]["details"]["fields"] == {"email": "Email is required.",
                                                        "password": "Password is required."}


def test_wrong_password_and_unknown_email_give_the_same_error(client: TestClient, homeowner: Account) -> None:
    wrong = sign_in(client, homeowner.email, "Wrong1234")
    unknown = sign_in(client, "nobody@example.com", "Wrong1234")
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()
    assert wrong.json()["error"]["code"] == "INVALID_CREDENTIALS"


def test_five_failed_logins_lock_the_account_for_15_minutes(client: TestClient, homeowner: Account,
                                                             db: Session) -> None:
    for _ in range(4):
        assert sign_in(client, homeowner.email, "Wrong1234").status_code == 401
    fifth = sign_in(client, homeowner.email, "Wrong1234")
    assert fifth.status_code == 423
    assert fifth.json()["error"]["code"] == "ACCOUNT_LOCKED"
    assert fifth.json()["error"]["details"]["locked_until"]
    # Even the right password is refused while locked.
    assert sign_in(client, homeowner.email, homeowner.password).status_code == 423
    clock.advance(timedelta(minutes=14, seconds=59))
    assert sign_in(client, homeowner.email, homeowner.password).status_code == 423
    clock.advance(timedelta(seconds=2))
    assert sign_in(client, homeowner.email, homeowner.password).status_code == 200
    attempts = db.execute(text("SELECT count(*) FROM login_attempts WHERE email = :e AND NOT success"),
                          {"e": homeowner.email}).scalar_one()
    assert attempts == 5


def test_a_successful_login_resets_the_failure_count(client: TestClient, homeowner: Account) -> None:
    for _ in range(4):
        sign_in(client, homeowner.email, "Wrong1234")
    login(client, homeowner)
    for _ in range(4):
        assert sign_in(client, homeowner.email, "Wrong1234").status_code == 401


def test_lockout_shows_on_the_homeowner_list_for_the_admin(client: TestClient, homeowner: Account,
                                                            admin: Account) -> None:
    for _ in range(5):
        sign_in(client, homeowner.email, "Wrong1234")
    detail = client.get(f"{API}/admin/homeowners/{homeowner.id}", headers=login(client, admin)).json()
    assert detail["locked_until"] is not None


def test_deactivated_account_cannot_sign_in(client: TestClient, supabase: FakeSupabase) -> None:
    sara = make_user(supabase, email="sara@example.com", status="deactivated")
    res = sign_in(client, sara.email, sara.password)
    assert res.status_code == 403 and res.json()["error"]["code"] == "ACCOUNT_DEACTIVATED"


def test_deactivated_in_our_database_is_refused_even_if_supabase_lets_them_in(
        client: TestClient, supabase: FakeSupabase) -> None:
    sara = make_user(supabase, email="sara@example.com", status="deactivated")
    supabase.users[sara.id].banned = False
    res = sign_in(client, sara.email, sara.password)
    assert res.status_code == 403 and res.json()["error"]["code"] == "ACCOUNT_DEACTIVATED"


def test_invited_user_without_password_cannot_sign_in(client: TestClient, supabase: FakeSupabase) -> None:
    invited = make_user(supabase, status="invited", password=None)
    assert sign_in(client, invited.email, "Anything123").status_code == 401


def test_supabase_down_is_a_503_and_does_not_count_as_a_failure(client: TestClient, homeowner: Account,
                                                                 supabase: FakeSupabase) -> None:
    supabase.down = True
    for _ in range(6):
        assert sign_in(client, homeowner.email, homeowner.password).status_code == 503
    supabase.down = False
    assert sign_in(client, homeowner.email, homeowner.password).status_code == 200


def test_access_token_expires_after_15_minutes_and_refresh_rotates(client: TestClient, homeowner: Account) -> None:
    headers = login(client, homeowner)
    old_cookie = client.cookies.get("sv_refresh")
    clock.advance(timedelta(minutes=15, seconds=1))
    assert client.get(f"{API}/me", headers=headers).status_code == 401
    refreshed = client.post(f"{API}/auth/refresh")
    assert refreshed.status_code == 200
    new_token = refreshed.json()["access_token"]
    assert client.get(f"{API}/me", headers={"Authorization": f"Bearer {new_token}"}).status_code == 200
    # The old refresh token no longer works.
    client.cookies.set("sv_refresh", old_cookie or "", path="/api/v1/auth")
    assert client.post(f"{API}/auth/refresh").status_code == 401


def test_refresh_token_lasts_7_days(client: TestClient, homeowner: Account) -> None:
    login(client, homeowner)
    clock.advance(timedelta(days=7, seconds=1))
    assert client.post(f"{API}/auth/refresh").status_code == 401


def test_logout_ends_the_session(client: TestClient, homeowner: Account) -> None:
    headers = login(client, homeowner)
    res = client.post(f"{API}/auth/logout", headers=headers)
    assert res.status_code == 204
    assert client.get(f"{API}/me", headers=headers).status_code == 401
    assert client.post(f"{API}/auth/refresh").status_code == 401


def test_missing_or_bad_token_is_401(client: TestClient) -> None:
    assert client.get(f"{API}/me").status_code == 401
    res = client.get(f"{API}/me", headers={"Authorization": "Bearer nope"})
    assert res.status_code == 401 and res.json()["error"]["code"] == "UNAUTHORIZED"


# ---------------------------------------------------------------------------
# 2FA sign-in step
# ---------------------------------------------------------------------------


def enable_2fa(client: TestClient, account: Account, supabase: FakeSupabase) -> None:
    headers = login(client, account)
    setup = client.post(f"{API}/me/totp/setup", headers=headers).json()
    import pyotp

    res = client.post(f"{API}/me/totp/enable", headers=headers, json={"code": pyotp.TOTP(setup["secret"]).now()})
    assert res.status_code == 200, res.text
    client.post(f"{API}/auth/logout", headers=headers)


def test_2fa_login_needs_the_code(client: TestClient, homeowner: Account, supabase: FakeSupabase) -> None:
    enable_2fa(client, homeowner, supabase)
    first = sign_in(client, homeowner.email, homeowner.password)
    assert first.status_code == 200 and first.json()["status"] == "totp_required"
    assert "access_token" not in first.json()
    mfa_token = first.json()["mfa_token"]
    bad = client.post(f"{API}/auth/login/totp", json={"mfa_token": mfa_token, "code": "000000"})
    assert bad.status_code == 401 and bad.json()["error"]["code"] == "INVALID_TOTP_CODE"
    ok = client.post(f"{API}/auth/login/totp", json={"mfa_token": mfa_token, "code": totp_code(supabase, homeowner)})
    assert ok.status_code == 200 and ok.json()["status"] == "ok" and ok.json()["user"]["totp_enabled"] is True
    assert "sv_refresh=" in ok.headers["set-cookie"]
    # The 2FA step is single use.
    again = client.post(f"{API}/auth/login/totp", json={"mfa_token": mfa_token, "code": totp_code(supabase, homeowner)})
    assert again.status_code == 401 and again.json()["error"]["code"] == "MFA_EXPIRED"


def test_wrong_2fa_codes_count_toward_the_same_lockout(client: TestClient, homeowner: Account,
                                                        supabase: FakeSupabase) -> None:
    enable_2fa(client, homeowner, supabase)
    sign_in(client, homeowner.email, "Wrong1234")
    sign_in(client, homeowner.email, "Wrong1234")
    mfa_token = sign_in(client, homeowner.email, homeowner.password).json()["mfa_token"]
    bad = wrong_code(totp_code(supabase, homeowner))
    assert client.post(f"{API}/auth/login/totp", json={"mfa_token": mfa_token, "code": bad}).status_code == 401
    assert client.post(f"{API}/auth/login/totp", json={"mfa_token": mfa_token, "code": bad}).status_code == 401
    locked = client.post(f"{API}/auth/login/totp", json={"mfa_token": mfa_token, "code": bad})
    assert locked.status_code == 423
    # The pending step ends with the lock.
    right = client.post(f"{API}/auth/login/totp", json={"mfa_token": mfa_token, "code": totp_code(supabase, homeowner)})
    assert right.status_code == 401


def test_2fa_step_expires_after_5_minutes(client: TestClient, homeowner: Account, supabase: FakeSupabase) -> None:
    enable_2fa(client, homeowner, supabase)
    mfa_token = sign_in(client, homeowner.email, homeowner.password).json()["mfa_token"]
    clock.advance(timedelta(minutes=5, seconds=1))
    res = client.post(f"{API}/auth/login/totp", json={"mfa_token": mfa_token, "code": totp_code(supabase, homeowner)})
    assert res.status_code == 401 and res.json()["error"]["code"] == "MFA_EXPIRED"


def test_database_outage_is_a_503_with_cors_headers(client: TestClient, homeowner: Account,
                                                     monkeypatch) -> None:  # type: ignore[no-untyped-def]
    from sqlalchemy.exc import OperationalError

    import app.routers.auth as auth_routes

    def broken(*_: object, **__: object) -> None:
        raise OperationalError("SELECT 1", {}, Exception("failed to resolve host"))

    monkeypatch.setattr(auth_routes, "_find_by_email", broken)
    res = client.post(f"{API}/auth/login", json={"email": homeowner.email, "password": "x"},
                      headers={"Origin": "http://localhost:3000"})
    assert res.status_code == 503 and res.json()["error"]["code"] == "SERVER_ERROR"
    assert res.headers["access-control-allow-origin"] == "http://localhost:3000"
