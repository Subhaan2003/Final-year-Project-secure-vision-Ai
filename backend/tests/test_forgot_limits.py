"""UP-07 limits on "Forgot password": 1 email per account per minute, 5 per hour, 100 per day for everyone."""

import threading
from datetime import timedelta

from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app import clock
from app.mailer import forgot_password_email
from app.maintenance import retention_cleanup
from tests.conftest import API, Account, link_token, login, make_user, outbox_link
from tests.fake_supabase import FakeSupabase


def forgot(client: TestClient, email: str) -> None:
    """Asks for a link. The answer must look the same every time, limited or not."""
    res = client.post(f"{API}/auth/password/forgot", json={"email": email})
    assert res.status_code == 202 and res.content == b""


def emails(db: Session, address: str | None = None) -> int:
    query = "SELECT count(*) FROM outbox_emails WHERE to_email = coalesce(:e, to_email)"
    return int(db.execute(text(query), {"e": address}).scalar_one())


def link_works(client: TestClient, link: str) -> bool:
    return client.post(f"{API}/auth/password/verify", json={"token": link_token(link)}).status_code == 200


def add_earlier_emails(db: Session, user: Account, count: int) -> None:
    """Forgot-password emails sent earlier today (more than an hour ago) by other people's requests."""
    db.execute(text(
        "INSERT INTO password_links (id, user_id, purpose, supabase_type, token_hash, from_forgot, expires_at, created_at)"
        " SELECT gen_random_uuid(), :u, 'reset', 'recovery', 'earlier-' || n, true, :t, :t"
        " FROM generate_series(1, :n) n"), {"u": user.id, "n": count, "t": clock.now() - timedelta(hours=2)})
    db.commit()


def test_one_email_per_minute_and_the_last_link_keeps_working(client: TestClient, homeowner: Account,
                                                              supabase: FakeSupabase, db: Session) -> None:
    forgot(client, homeowner.email)
    link = outbox_link(db, homeowner.email)
    clock.advance(timedelta(seconds=55))
    forgot(client, homeowner.email)
    assert emails(db) == 1
    # Asking Supabase for another link would have cancelled the first one.
    assert supabase.calls.count("generate_link:recovery") == 1
    assert client.post(f"{API}/auth/password/reset",
                       json={"token": link_token(link), "new_password": "NewPass123"}).status_code == 204
    clock.advance(timedelta(seconds=5))
    forgot(client, homeowner.email)
    assert emails(db) == 2


def test_five_emails_per_hour(client: TestClient, homeowner: Account, other_homeowner: Account, db: Session) -> None:
    for _ in range(5):
        forgot(client, homeowner.email)
        clock.advance(timedelta(minutes=2))
    assert emails(db) == 5
    last = outbox_link(db, homeowner.email)
    forgot(client, homeowner.email)
    assert emails(db) == 5 and link_works(client, last)
    forgot(client, other_homeowner.email)  # the limit is per account
    assert emails(db, other_homeowner.email) == 1
    clock.advance(timedelta(minutes=50))  # an hour after the first email
    forgot(client, homeowner.email)
    assert emails(db, homeowner.email) == 6


def test_hundred_emails_per_day_for_the_whole_system(client: TestClient, supabase: FakeSupabase, homeowner: Account,
                                                     other_homeowner: Account, db: Session) -> None:
    add_earlier_emails(db, make_user(supabase), 99)
    forgot(client, homeowner.email)
    forgot(client, other_homeowner.email)
    assert emails(db, homeowner.email) == 1 and emails(db, other_homeowner.email) == 0
    assert link_works(client, outbox_link(db, homeowner.email))
    clock.advance(timedelta(hours=22))  # a day after the first 99
    forgot(client, other_homeowner.email)
    assert emails(db, other_homeowner.email) == 1


def test_requests_at_the_same_moment_send_one_email(supabase: FakeSupabase, homeowner: Account, db: Session) -> None:
    """Each thread has its own database connection, like separate server instances."""
    start = threading.Barrier(8)

    def ask() -> None:
        start.wait()
        forgot_password_email(supabase, homeowner.email)

    threads = [threading.Thread(target=ask) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(30)
    assert emails(db) == 1


def test_requests_at_the_same_moment_cannot_pass_the_daily_limit(supabase: FakeSupabase, db: Session) -> None:
    add_earlier_emails(db, make_user(supabase), 98)
    people = [make_user(supabase) for _ in range(8)]
    threads = [threading.Thread(target=forgot_password_email, args=(supabase, p.email)) for p in people]
    for t in threads:
        t.start()
    for t in threads:
        t.join(30)
    assert emails(db) == 2


def test_the_administrators_resend_is_not_limited_and_not_counted(client: TestClient, admin: Account,
                                                                  supabase: FakeSupabase, db: Session) -> None:
    headers = login(client, admin)
    new = client.post(f"{API}/admin/homeowners", headers=headers, json={
        "full_name": "New Owner", "email": "new.owner@example.com", "phone": "+92 300 7654321"}).json()
    add_earlier_emails(db, make_user(supabase), 99)
    resend = f"{API}/admin/homeowners/{new['id']}/send-password-link"
    for _ in range(7):
        assert client.post(resend, headers=headers).status_code == 204
    assert emails(db) == 8
    forgot(client, new["email"])  # the invited Homeowner still has their own place, the 100th
    assert emails(db) == 9
    forgot(client, new["email"])
    assert emails(db) == 9
    assert client.post(resend, headers=headers).status_code == 204  # also when every limit is reached
    assert emails(db) == 10


def test_unknown_and_deactivated_addresses_do_not_use_up_the_daily_limit(client: TestClient, supabase: FakeSupabase,
                                                                         homeowner: Account, db: Session) -> None:
    gone = make_user(supabase, status="deactivated")
    add_earlier_emails(db, make_user(supabase), 99)
    for address in ("nobody@example.com", gone.email):
        forgot(client, address)
    forgot(client, homeowner.email)
    assert emails(db) == 1


def test_a_failed_attempt_counts_and_keeps_the_last_link(client: TestClient, homeowner: Account,
                                                         supabase: FakeSupabase, db: Session) -> None:
    forgot(client, homeowner.email)
    link = outbox_link(db, homeowner.email)
    clock.advance(timedelta(minutes=1))
    supabase.down = True
    forgot(client, homeowner.email)
    supabase.down = False
    assert link_works(client, link)
    forgot(client, homeowner.email)
    assert emails(db) == 1


def test_deactivation_and_cleanup_do_not_reset_the_count(client: TestClient, admin: Account, homeowner: Account,
                                                         supabase: FakeSupabase, db: Session) -> None:
    headers = login(client, admin)
    forgot(client, homeowner.email)
    for action in ("deactivate", "reactivate"):
        assert client.post(f"{API}/admin/homeowners/{homeowner.id}/{action}", headers=headers).status_code == 200
    assert not link_works(client, outbox_link(db, homeowner.email))
    retention_cleanup(db, supabase)
    forgot(client, homeowner.email)
    assert emails(db) == 1
