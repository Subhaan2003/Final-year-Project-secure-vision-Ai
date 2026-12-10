"""UP-07 forgot/reset password and the UP-02 set-password link: single use, 15 minutes."""

from datetime import timedelta

from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app import clock
from tests.conftest import API, Account, link_token, login, make_user, outbox_link
from tests.fake_supabase import FakeSupabase


def count_emails(db: Session) -> int:
    return int(db.execute(text("SELECT count(*) FROM outbox_emails")).scalar_one())


def test_forgot_password_gives_the_same_answer_for_any_email(client: TestClient, homeowner: Account,
                                                             db: Session) -> None:
    known = client.post(f"{API}/auth/password/forgot", json={"email": homeowner.email})
    unknown = client.post(f"{API}/auth/password/forgot", json={"email": "nobody@example.com"})
    assert known.status_code == unknown.status_code == 202
    assert known.content == unknown.content == b""
    assert count_emails(db) == 1
    assert outbox_link(db, homeowner.email).startswith("http://localhost:3000/reset-password?token=")


def test_forgot_password_rejects_a_bad_email(client: TestClient) -> None:
    res = client.post(f"{API}/auth/password/forgot", json={"email": "not-an-email"})
    assert res.status_code == 422
    assert res.json()["error"]["details"]["fields"]["email"] == "Enter a valid email address."


def test_deactivated_accounts_get_no_reset_email(client: TestClient, supabase: FakeSupabase, db: Session) -> None:
    sara = make_user(supabase, status="deactivated")
    assert client.post(f"{API}/auth/password/forgot", json={"email": sara.email}).status_code == 202
    assert count_emails(db) == 0


def test_reset_link_sets_a_new_password_once(client: TestClient, homeowner: Account, db: Session) -> None:
    client.post(f"{API}/auth/password/forgot", json={"email": homeowner.email})
    token = link_token(outbox_link(db, homeowner.email))
    info = client.post(f"{API}/auth/password/verify", json={"token": token})
    assert info.status_code == 200 and info.json() == {"purpose": "reset", "email": homeowner.email}
    res = client.post(f"{API}/auth/password/reset", json={"token": token, "new_password": "NewPass123"})
    assert res.status_code == 204
    assert client.post(f"{API}/auth/login", json={"email": homeowner.email, "password": "NewPass123"}).status_code == 200
    assert client.post(f"{API}/auth/login", json={"email": homeowner.email,
                                                   "password": homeowner.password}).status_code == 401
    again = client.post(f"{API}/auth/password/reset", json={"token": token, "new_password": "Other1234"})
    assert again.status_code == 410 and again.json()["error"]["code"] == "TOKEN_EXPIRED"


def test_links_expire_after_15_minutes(client: TestClient, homeowner: Account, db: Session) -> None:
    client.post(f"{API}/auth/password/forgot", json={"email": homeowner.email})
    token = link_token(outbox_link(db, homeowner.email))
    clock.advance(timedelta(minutes=14, seconds=50))
    assert client.post(f"{API}/auth/password/verify", json={"token": token}).status_code == 200
    clock.advance(timedelta(seconds=11))
    res = client.post(f"{API}/auth/password/verify", json={"token": token})
    assert res.status_code == 410 and res.json()["error"]["code"] == "TOKEN_EXPIRED"


def test_a_new_link_replaces_the_old_one(client: TestClient, homeowner: Account, db: Session) -> None:
    client.post(f"{API}/auth/password/forgot", json={"email": homeowner.email})
    first = link_token(outbox_link(db, homeowner.email))
    clock.advance(timedelta(seconds=1))
    client.post(f"{API}/auth/password/forgot", json={"email": homeowner.email})
    second = link_token(outbox_link(db, homeowner.email))
    assert first != second
    assert client.post(f"{API}/auth/password/verify", json={"token": first}).status_code == 410
    assert client.post(f"{API}/auth/password/verify", json={"token": second}).status_code == 200


def test_unknown_token_is_invalid(client: TestClient) -> None:
    res = client.post(f"{API}/auth/password/verify", json={"token": "made-up"})
    assert res.status_code == 400 and res.json()["error"]["code"] == "TOKEN_INVALID"


def test_reset_enforces_the_password_policy(client: TestClient, homeowner: Account, db: Session) -> None:
    client.post(f"{API}/auth/password/forgot", json={"email": homeowner.email})
    token = link_token(outbox_link(db, homeowner.email))
    for weak, message in (("short1", "Use at least 8 characters."), ("lettersonly", "Include at least one number."),
                          ("12345678", "Include at least one letter."), ("a1" * 65, "Use at most 128 characters.")):
        res = client.post(f"{API}/auth/password/reset", json={"token": token, "new_password": weak})
        assert res.status_code == 422
        assert res.json()["error"]["details"]["fields"]["new_password"] == message
    # A rejected password does not use up the link.
    assert client.post(f"{API}/auth/password/verify", json={"token": token}).status_code == 200


def test_reset_signs_out_everywhere_and_clears_a_lockout(client: TestClient, homeowner: Account,
                                                         db: Session) -> None:
    headers = login(client, homeowner)
    for _ in range(5):
        client.post(f"{API}/auth/login", json={"email": homeowner.email, "password": "Wrong1234"})
    client.post(f"{API}/auth/password/forgot", json={"email": homeowner.email})
    token = link_token(outbox_link(db, homeowner.email))
    assert client.post(f"{API}/auth/password/reset", json={"token": token, "new_password": "NewPass123"}).status_code == 204
    assert client.get(f"{API}/me", headers=headers).status_code == 401
    assert client.post(f"{API}/auth/login", json={"email": homeowner.email, "password": "NewPass123"}).status_code == 200


def test_supabase_refusing_the_token_uses_up_our_link(client: TestClient, homeowner: Account, db: Session,
                                                     supabase: FakeSupabase) -> None:
    client.post(f"{API}/auth/password/forgot", json={"email": homeowner.email})
    token = link_token(outbox_link(db, homeowner.email))
    supabase.links[token]["used"] = True  # e.g. expired on Supabase's side
    res = client.post(f"{API}/auth/password/reset", json={"token": token, "new_password": "NewPass123"})
    assert res.status_code == 410
    assert client.post(f"{API}/auth/password/verify", json={"token": token}).status_code == 410
