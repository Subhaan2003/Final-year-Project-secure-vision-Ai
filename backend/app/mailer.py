"""Set-password and reset links (UP-02, UP-07), and how their emails go out.

Supabase makes the single-use token (admin generate_link, which sends no
email). We keep only its hash, with a 15-minute expiry. EMAIL_MODE decides
what happens to the email:

- "outbox" (default): saved in the outbox table; nothing is sent.
- "smtp": sent over SMTP with STARTTLS; nothing is saved in the outbox.

Callers always go in this order: create the link, commit, then `deliver`.
So a mail failure never undoes the account or link, and no database
connection is held while waiting for the mail server.
"""

import logging
import smtplib
import ssl
from dataclasses import dataclass, field
from datetime import timedelta
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid
from html import escape
from urllib.parse import quote

from sqlalchemy import ColumnElement, func, select, update
from sqlalchemy.orm import Session

from app import clock
from app.config import Settings, get_settings
from app.crypto import hash_token, new_token
from app.db import new_session
from app.models import OutboxEmail, PasswordLink, Profile
from app.supabase import SupabaseClient

log = logging.getLogger("app.mailer")

PASSWORD_LINK_TTL = timedelta(minutes=15)
# UP-07 "Forgot password" limits. They count rows in password_links, so they survive restarts and
# are shared by every server. Links sent by an Administrator are not limited and not counted.
FORGOT_ACCOUNT_LIMITS = ((timedelta(minutes=1), 1), (timedelta(hours=1), 5))
FORGOT_SYSTEM_LIMIT = (timedelta(days=1), 100)
FORGOT_LOCK = 7_070_001  # any fixed number: names the database lock below
SMTP_TIMEOUT_SECONDS = 10.0  # for each step of the conversation
# Our name in the SMTP greeting. Without it smtplib looks this computer's name up in DNS, which can take seconds.
SMTP_CLIENT_NAME = "[127.0.0.1]"


class EmailNotSent(Exception):
    """The mail server could not be reached or refused the email. Carries no details on purpose."""


@dataclass(frozen=True)
class LinkEmail:
    to: str
    subject: str
    body: str
    button: str
    link: str = field(repr=False)  # never printed or logged by accident


def new_password_link(db: Session, supabase: SupabaseClient, user: Profile, purpose: str) -> LinkEmail:
    """Creates a fresh link (older unused ones stop working). Commit, then `deliver` the result."""
    link = supabase.admin_generate_link("recovery", user.email)
    return link_email(db, user, purpose, "recovery", link.hashed_token)


def link_email(db: Session, user: Profile, purpose: str, supabase_type: str, token: str,
               row: PasswordLink | None = None) -> LinkEmail:
    """Records the link (in `row`, if one was reserved) and writes its email.
    Commit, then `deliver` the result."""
    now = clock.now()
    db.execute(
        update(PasswordLink)
        .where(PasswordLink.user_id == user.id, PasswordLink.used_at.is_(None))
        .values(expires_at=now)
    )
    if row is None:
        row = PasswordLink(user_id=user.id, purpose=purpose, supabase_type=supabase_type)
        db.add(row)
    row.token_hash = hash_token(token)
    row.expires_at = now + PASSWORD_LINK_TTL
    settings = get_settings()
    path = "/set-password" if purpose == "set" else "/reset-password"
    url = f"{settings.web_origin}{path}?token={quote(token, safe='')}"
    if purpose == "set":
        mail = LinkEmail(
            to=user.email,
            subject="Set your Secure Vision AI password",
            body=(
                f"Hello {user.full_name},\n\nAn administrator created a Secure Vision AI account for you. "
                "Use the link below to set your password. The link works once and expires in 15 minutes."
            ),
            button="Set password",
            link=url,
        )
    else:
        mail = LinkEmail(
            to=user.email,
            subject="Reset your Secure Vision AI password",
            body=(
                f"Hello {user.full_name},\n\nWe received a request to reset your password. Use the link below "
                "to choose a new one. The link works once and expires in 15 minutes. If you did not ask for "
                "this, you can ignore this email."
            ),
            button="Reset password",
            link=url,
        )
    if settings.email_mode == "outbox":
        db.add(OutboxEmail(to_email=mail.to, subject=mail.subject, body=mail.body, link=mail.link))
        # The link itself is not logged; read it with `python -m app.cli outbox`.
        log.info("Email captured in the outbox: %r", mail.subject)
    return mail


def deliver(mail: LinkEmail) -> None:
    """Sends the email in smtp mode (in outbox mode it is already saved). Raises EmailNotSent."""
    settings = get_settings()
    if settings.email_mode != "smtp":
        return
    failure = _send_smtp(settings, mail)
    if failure is not None:
        # Only the error's type and SMTP code: a server's reply text could repeat parts of the email.
        log.warning("Email could not be sent: %r (%s)", mail.subject, failure)
        raise EmailNotSent()
    log.info("Email sent: %r", mail.subject)


def _reserve_forgot_email(db: Session, user: Profile, purpose: str) -> PasswordLink | None:
    """Takes one of the allowed "Forgot password" emails, or returns None when a limit is reached.

    The lock makes "count, then add" one step, so requests at the same moment (also on different
    servers) cannot both take the last place. The row is saved before Supabase or the mail server is
    called, so a failed attempt counts too. Until `link_email` fills it in, the row opens nothing.
    """
    db.execute(select(func.pg_advisory_xact_lock(FORGOT_LOCK)))  # released by the commit or rollback
    now = clock.now()

    def reached(window: timedelta, limit: int, *only: ColumnElement[bool]) -> bool:
        count = db.scalar(select(func.count()).select_from(PasswordLink).where(
            PasswordLink.from_forgot, PasswordLink.created_at > now - window, *only))
        return (count or 0) >= limit

    if reached(*FORGOT_SYSTEM_LIMIT):
        db.rollback()
        log.warning("Forgot password: the daily limit for the whole system is reached; nothing sent")
        return None
    if any(reached(window, limit, PasswordLink.user_id == user.id) for window, limit in FORGOT_ACCOUNT_LIMITS):
        db.rollback()
        log.info("Forgot password: the limit for one account is reached; nothing sent")
        return None
    row = PasswordLink(user_id=user.id, purpose=purpose, supabase_type="recovery", from_forgot=True,
                       token_hash=hash_token(new_token()), expires_at=now, created_at=now)
    db.add(row)
    db.commit()
    return row


def forgot_password_email(supabase: SupabaseClient, address: str) -> None:
    """UP-07, run after the response has gone out, so the caller learns nothing about the account
    from the answer or from how long it took. Never raises."""
    try:
        with new_session() as db:
            user = db.query(Profile).filter(Profile.email == address).one_or_none()
            if user is None or user.status == "deactivated":
                return
            purpose = "set" if user.status == "invited" else "reset"
            row = _reserve_forgot_email(db, user, purpose)
            if row is None:
                return  # before Supabase is asked for a new link, so the last link keeps working
            link = supabase.admin_generate_link("recovery", user.email)
            mail = link_email(db, user, purpose, "recovery", link.hashed_token, row)
            db.commit()
        deliver(mail)
    except EmailNotSent:
        pass  # already logged
    except Exception as exc:
        # No traceback: it could show the token.
        log.warning("Password reset email not prepared (%s)", type(exc).__name__)


def _message(settings: Settings, mail: LinkEmail) -> EmailMessage:
    message = EmailMessage()
    message["Subject"] = mail.subject
    message["From"] = formataddr((settings.smtp_from_name, settings.smtp_username))
    message["To"] = mail.to
    message["Date"] = formatdate()
    message["Message-ID"] = make_msgid(domain=settings.smtp_username.rpartition("@")[2])
    message.set_content(f"{mail.body}\n\n{mail.link}\n")
    paragraphs = "".join(f"<p>{escape(p)}</p>" for p in mail.body.split("\n\n"))
    link = escape(mail.link, quote=True)
    message.add_alternative(
        '<!doctype html><html lang="en"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5">'
        f"{paragraphs}"
        f'<p><a href="{link}" style="display:inline-block;padding:10px 18px;background:#1d4ed8;color:#ffffff;'
        f'text-decoration:none;border-radius:6px">{escape(mail.button)}</a></p>'
        f'<p>If the button does not work, copy this link into your browser:<br><a href="{link}">{link}</a></p>'
        "</body></html>\n",
        subtype="html",
    )
    return message


def _tls_context() -> ssl.SSLContext:
    """Checks the mail server's certificate and host name."""
    return ssl.create_default_context()


def _send_smtp(settings: Settings, mail: LinkEmail) -> str | None:
    """Returns None when the mail server accepted the email, else a short reason that is safe to log."""
    assert settings.smtp_port is not None  # checked at startup
    try:
        message = _message(settings, mail)
        smtp = smtplib.SMTP(settings.smtp_host, settings.smtp_port, SMTP_CLIENT_NAME, timeout=SMTP_TIMEOUT_SECONDS)
        try:
            smtp.starttls(context=_tls_context())  # raises if the server has no STARTTLS; never sends in the clear
            smtp.login(settings.smtp_username, settings.smtp_password.get_secret_value())
            smtp.send_message(message)
        finally:
            smtp.close()
    except smtplib.SMTPResponseException as exc:
        return f"{type(exc).__name__} {exc.smtp_code}"
    except (OSError, ValueError) as exc:  # SMTPException is an OSError; so are timeouts and TLS errors
        return type(exc).__name__
    return None
