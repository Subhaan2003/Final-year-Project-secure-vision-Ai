"""Set-password and reset links (UP-02, UP-07), and the email outbox.

Supabase makes the single-use token (admin generate_link, which sends no
email). We keep its hash with a 15-minute expiry, and the email goes to the
outbox table (team decision: captured email until a provider is chosen).
"""

import logging
from datetime import timedelta
from urllib.parse import quote

from sqlalchemy import update
from sqlalchemy.orm import Session

from app import clock
from app.config import get_settings
from app.crypto import hash_token
from app.models import OutboxEmail, PasswordLink, Profile
from app.supabase import SupabaseClient

log = logging.getLogger("app.mailer")

PASSWORD_LINK_TTL = timedelta(minutes=15)


def send_password_link(db: Session, supabase: SupabaseClient, user: Profile, purpose: str,
                       *, supabase_type: str | None = None) -> None:
    """Creates a fresh link (older unused ones stop working) and emails it."""
    kind = supabase_type or "recovery"
    link = supabase.admin_generate_link(kind, user.email)
    send_link_email(db, user, purpose, kind, link.hashed_token)


def send_link_email(db: Session, user: Profile, purpose: str, supabase_type: str, token: str) -> None:
    now = clock.now()
    db.execute(
        update(PasswordLink)
        .where(PasswordLink.user_id == user.id, PasswordLink.used_at.is_(None))
        .values(expires_at=now)
    )
    db.add(
        PasswordLink(
            user_id=user.id,
            purpose=purpose,
            supabase_type=supabase_type,
            token_hash=hash_token(token),
            expires_at=now + PASSWORD_LINK_TTL,
        )
    )
    path = "/set-password" if purpose == "set" else "/reset-password"
    url = f"{get_settings().web_origin}{path}?token={quote(token, safe='')}"
    if purpose == "set":
        subject = "Set your Secure Vision AI password"
        body = (
            f"Hello {user.full_name},\n\nAn administrator created a Secure Vision AI account for you. "
            "Use the link below to set your password. The link works once and expires in 15 minutes."
        )
    else:
        subject = "Reset your Secure Vision AI password"
        body = (
            f"Hello {user.full_name},\n\nWe received a request to reset your password. Use the link below "
            "to choose a new one. The link works once and expires in 15 minutes. If you did not ask for "
            "this, you can ignore this email."
        )
    db.add(OutboxEmail(to_email=user.email, subject=subject, body=body, link=url))
    # The link itself is not logged; read it with `python -m app.cli outbox`.
    log.info("Email captured in the outbox: %r", subject)
