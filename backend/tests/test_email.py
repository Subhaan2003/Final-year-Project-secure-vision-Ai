"""EMAIL_MODE=smtp: set-password and reset emails are really sent (here: to a fake server on this computer)."""

import logging
import re
import socket
import ssl
import threading
import time
from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest
import uvicorn
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import text
from sqlalchemy.orm import Session

from app import mailer
from app.cli import main as cli
from app.config import Settings, get_settings
from app.main import app, create_app
from tests.conftest import API, Account, link_token, login, make_user
from tests.fake_smtp import FakeSmtp, Received, make_certificate
from tests.fake_supabase import FakeSupabase

USERNAME = "noreply@securevision.test"
SMTP_PASSWORD = "smtp-pass-ZXCV-456"
SMTP_ENV = {"EMAIL_MODE": "smtp", "SMTP_HOST": "127.0.0.1", "SMTP_PORT": "587", "SMTP_USERNAME": USERNAME,
            "SMTP_PASSWORD": SMTP_PASSWORD, "SMTP_FROM_NAME": "Secure Vision AI"}
NEW = {"full_name": "New <b>Owner</b>", "email": "new.owner@example.com", "phone": "+92 300 7654321"}


@pytest.fixture(scope="session")
def certificate(tmp_path_factory: pytest.TempPathFactory) -> Path:
    return make_certificate(tmp_path_factory.mktemp("smtp"))


def use_env(monkeypatch: pytest.MonkeyPatch, **values: str) -> None:
    for name, value in (SMTP_ENV | values).items():
        monkeypatch.setenv(name, value)
    get_settings.cache_clear()


@pytest.fixture
def smtp(certificate: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeSmtp]:
    """Switches the app to smtp mode with a working fake mail server."""
    server = FakeSmtp(USERNAME, SMTP_PASSWORD, certificate)
    server.start()
    use_env(monkeypatch, SMTP_PORT=str(server.port))
    monkeypatch.setattr(mailer, "_tls_context", lambda: ssl.create_default_context(cafile=str(certificate)))
    yield server
    server.stop()
    monkeypatch.undo()
    get_settings.cache_clear()


def outbox_count(db: Session) -> int:
    return int(db.execute(text("SELECT count(*) FROM outbox_emails")).scalar_one())


def parts(mail: Received) -> tuple[str, str]:
    plain, html = mail.message.get_body(("plain",)), mail.message.get_body(("html",))
    assert plain is not None and html is not None
    return plain.get_content(), html.get_content()


def link_in(mail: Received) -> str:
    plain, html = parts(mail)
    link = re.search(r"http://\S+", plain)
    assert link is not None
    assert f'href="{link.group()}"' in html
    return link.group()


# --- Settings ---------------------------------------------------------------


@pytest.mark.parametrize("name", ["SMTP_HOST", "SMTP_PORT", "SMTP_USERNAME", "SMTP_PASSWORD", "SMTP_FROM_NAME"])
def test_startup_fails_and_names_the_missing_value(monkeypatch: pytest.MonkeyPatch, name: str) -> None:
    use_env(monkeypatch, **{name: " "})
    try:
        with pytest.raises(ValidationError) as error:
            create_app()
    finally:
        monkeypatch.undo()
        get_settings.cache_clear()
    message = str(error.value)
    assert f"EMAIL_MODE=smtp needs these values in backend/.env: {name}." in message
    assert SMTP_PASSWORD not in message


def test_startup_rejects_a_username_that_is_not_an_email(monkeypatch: pytest.MonkeyPatch) -> None:
    use_env(monkeypatch, SMTP_USERNAME="apikey")
    with pytest.raises(ValidationError, match="SMTP_USERNAME must be an email address") as error:
        Settings()
    get_settings.cache_clear()
    assert SMTP_PASSWORD not in str(error.value)


def test_outbox_is_the_default_and_needs_no_smtp_values(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("EMAIL_MODE")
    settings = Settings(_env_file=None)  # type: ignore[call-arg]
    assert settings.email_mode == "outbox" and settings.smtp_port is None


# --- Sending ----------------------------------------------------------------


def test_create_homeowner_sends_the_set_password_email(client: TestClient, admin: Account, db: Session,
                                                       smtp: FakeSmtp, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    assert client.post(f"{API}/admin/homeowners", headers=login(client, admin), json=NEW).status_code == 201
    [mail] = smtp.inbox
    assert mail.encrypted and smtp.plaintext_logins == 0
    assert (mail.sender, mail.recipient) == (USERNAME, NEW["email"])
    assert mail.message["From"] == f"Secure Vision AI <{USERNAME}>" and mail.message["To"] == NEW["email"]
    assert mail.message["Subject"] == "Set your Secure Vision AI password"
    plain, html = parts(mail)
    assert "Hello New <b>Owner</b>," in plain and "expires in 15 minutes" in plain
    assert "New &lt;b&gt;Owner&lt;/b&gt;" in html and "<b>" not in html  # names cannot add HTML
    link = link_in(mail)
    assert link.startswith("http://localhost:3000/set-password?token=")
    token = link_token(link)
    assert outbox_count(db) == 0
    assert "Email sent" in caplog.text
    for secret in (token, link, SMTP_PASSWORD):
        assert secret not in caplog.text
    assert client.post(f"{API}/auth/password/reset",
                       json={"token": token, "new_password": "MyHome123"}).status_code == 204


def test_forgot_password_sends_the_reset_email(client: TestClient, homeowner: Account, db: Session,
                                               smtp: FakeSmtp, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    assert client.post(f"{API}/auth/password/forgot", json={"email": homeowner.email}).status_code == 202
    [mail] = smtp.inbox
    assert mail.encrypted and mail.message["Subject"] == "Reset your Secure Vision AI password"
    link = link_in(mail)
    assert link.startswith("http://localhost:3000/reset-password?token=")
    assert outbox_count(db) == 0
    assert "Email sent" in caplog.text
    assert link_token(link) not in caplog.text and SMTP_PASSWORD not in caplog.text
    assert client.post(f"{API}/auth/password/reset",
                       json={"token": link_token(link), "new_password": "NewPass123"}).status_code == 204


def test_outbox_command_says_when_emails_are_really_sent(smtp: FakeSmtp, capsys: pytest.CaptureFixture[str]) -> None:
    assert cli(["outbox"]) == 0
    assert "EMAIL_MODE is smtp" in capsys.readouterr().out


# --- Failures ---------------------------------------------------------------


def break_server(smtp: FakeSmtp, monkeypatch: pytest.MonkeyPatch, how: str) -> None:
    if how == "wrong password":
        smtp.password = "something-else"
    elif how == "no starttls":
        smtp.offer_starttls = False
    elif how == "refused":
        smtp.refuse_data = True
    elif how == "untrusted certificate":
        monkeypatch.setattr(mailer, "_tls_context", ssl.create_default_context)
    elif how == "timeout":
        monkeypatch.setattr(mailer, "SMTP_TIMEOUT_SECONDS", 0.3)
        smtp.hold.clear()
    elif how == "down":
        smtp.stop()


def repair_server(smtp: FakeSmtp) -> None:
    smtp.password, smtp.offer_starttls, smtp.refuse_data = SMTP_PASSWORD, True, False


@pytest.mark.parametrize("how", ["wrong password", "no starttls", "refused", "untrusted certificate", "timeout",
                                 "down"])
def test_a_failed_email_keeps_the_homeowner_and_tells_the_administrator(
        client: TestClient, admin: Account, db: Session, supabase: FakeSupabase, smtp: FakeSmtp, how: str,
        monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    headers = login(client, admin)
    break_server(smtp, monkeypatch, how)
    res = client.post(f"{API}/admin/homeowners", headers=headers, json=NEW)
    assert res.status_code == 502
    assert "account was created, but the set-password email could not be sent" in res.json()["error"]["message"]
    assert smtp.inbox == [] and smtp.plaintext_logins == 0 and outbox_count(db) == 0

    [created] = client.get(f"{API}/admin/homeowners", headers=headers).json()["items"]
    assert created["email"] == NEW["email"] and created["status"] == "invited"
    assert supabase.by_email(NEW["email"]) is not None

    again = client.post(f"{API}/admin/homeowners/{created['id']}/send-password-link", headers=headers)
    assert again.status_code == 502
    assert again.json()["error"]["message"].startswith("The set-password email could not be sent.")
    actions = [e["action"] for e in client.get(f"{API}/admin/audit-log", headers=headers).json()["items"]]
    assert actions == ["homeowner.created"]  # no "link sent" entry for an email that was not sent

    assert "Email could not be sent" in caplog.text
    everything = caplog.text + res.text + again.text
    for secret in (*supabase.links, "token=", SMTP_PASSWORD):
        assert secret not in everything


def test_the_link_can_be_resent_after_a_failure(client: TestClient, admin: Account, smtp: FakeSmtp,
                                                monkeypatch: pytest.MonkeyPatch) -> None:
    headers = login(client, admin)
    break_server(smtp, monkeypatch, "wrong password")
    assert client.post(f"{API}/admin/homeowners", headers=headers, json=NEW).status_code == 502
    [created] = client.get(f"{API}/admin/homeowners", headers=headers).json()["items"]
    repair_server(smtp)
    assert client.post(f"{API}/admin/homeowners/{created['id']}/send-password-link", headers=headers).status_code == 204
    [mail] = smtp.inbox
    assert client.post(f"{API}/auth/password/reset", json={"token": link_token(link_in(mail)),
                                                           "new_password": "MyHome123"}).status_code == 204


def test_forgot_password_answers_the_same_when_sending_fails(client: TestClient, homeowner: Account, smtp: FakeSmtp,
                                                             supabase: FakeSupabase,
                                                             monkeypatch: pytest.MonkeyPatch) -> None:
    break_server(smtp, monkeypatch, "wrong password")
    known = client.post(f"{API}/auth/password/forgot", json={"email": homeowner.email})
    limited = client.post(f"{API}/auth/password/forgot", json={"email": homeowner.email})
    supabase.down = True
    other = make_user(supabase)
    no_supabase = client.post(f"{API}/auth/password/forgot", json={"email": other.email})
    unknown = client.post(f"{API}/auth/password/forgot", json={"email": "nobody@example.com"})
    for res in (known, limited, no_supabase, unknown):
        assert res.status_code == 202 and res.content == b""
        assert dict(res.headers) == dict(unknown.headers)


@pytest.fixture
def live_server(supabase: FakeSupabase) -> Iterator[str]:
    """The API on a real uvicorn server: TestClient waits for background work, a real client does not."""
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    for _ in range(200):
        if server.started:
            break
        time.sleep(0.05)
    assert server.started
    yield f"http://127.0.0.1:{port}"
    server.should_exit = True
    thread.join(10)


def test_forgot_password_never_waits_for_the_mail_server(live_server: str, homeowner: Account, smtp: FakeSmtp,
                                                         supabase: FakeSupabase) -> None:
    """The mail server is stuck, yet known, unknown and limited addresses are both answered straight away,
    also when the next request uses the same connection."""
    make_user(supabase, email="gone@example.com", status="deactivated")
    smtp.hold.clear()
    with httpx.Client(base_url=live_server, timeout=5) as http:
        for address in (homeowner.email, "nobody@example.com", "gone@example.com", homeowner.email):
            res = http.post(f"{API}/auth/password/forgot", json={"email": address})
            assert res.status_code == 202 and res.content == b""
        assert smtp.contacted.wait(5)  # the email really was on its way
        assert smtp.inbox == []  # and every answer came before it was sent
        assert http.get("/health").status_code == 200
    smtp.hold.set()
    for _ in range(100):
        if smtp.inbox:
            break
        time.sleep(0.05)
    assert [m.recipient for m in smtp.inbox] == [homeowner.email]  # the second one was over the limit
