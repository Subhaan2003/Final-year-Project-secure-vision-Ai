"""Sessions, role checks (UP-03) and the sign-in lockout (UP-08).

FastAPI owns the browser session: a 15-minute access token (Bearer) and a
7-day refresh token in an httpOnly cookie, both random and stored as hashes.
The Supabase session behind it stays on the server (encrypted).
"""

import uuid
from dataclasses import dataclass
from datetime import timedelta
from typing import Annotated

from fastapi import Depends, Request, Response
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app import clock
from app.config import get_settings
from app.crypto import decrypt_session_secret, encrypt_session_secret, hash_token, new_token
from app.db import get_db
from app.errors import ApiError, forbidden, unauthorized
from app.models import MfaChallenge, PasswordLink, Profile, StreamToken, UserSession
from app.supabase import SupabaseClient, SupabaseError, SupabaseUnavailable, SupaSession

ACCESS_TOKEN_TTL = timedelta(minutes=15)
REFRESH_TOKEN_TTL = timedelta(days=7)
MFA_TOKEN_TTL = timedelta(minutes=5)
REFRESH_COOKIE = "sv_refresh"
COOKIE_PATH = "/api/v1/auth"

MAX_FAILED_LOGINS = 5
LOCK_DURATION = timedelta(minutes=15)


# ---------------------------------------------------------------------------
# Sessions
# ---------------------------------------------------------------------------


@dataclass
class IssuedTokens:
    access_token: str
    refresh_token: str


def _store_supabase(row: UserSession | MfaChallenge, supa: SupaSession) -> None:
    row.supabase_access_enc = encrypt_session_secret(supa.access_token)
    row.supabase_refresh_enc = encrypt_session_secret(supa.refresh_token)
    if isinstance(row, UserSession):
        row.supabase_expires_at = supa.expires_at


def create_session(db: Session, user: Profile, supa: SupaSession) -> IssuedTokens:
    access, refresh = new_token(), new_token()
    now = clock.now()
    row = UserSession(
        user_id=user.id,
        access_token_hash=hash_token(access),
        refresh_token_hash=hash_token(refresh),
        access_expires_at=now + ACCESS_TOKEN_TTL,
        refresh_expires_at=now + REFRESH_TOKEN_TTL,
    )
    _store_supabase(row, supa)
    db.add(row)
    return IssuedTokens(access, refresh)


def rotate_session(row: UserSession) -> IssuedTokens:
    """Refresh: both tokens are replaced on every use."""
    access, refresh = new_token(), new_token()
    now = clock.now()
    row.access_token_hash = hash_token(access)
    row.refresh_token_hash = hash_token(refresh)
    row.access_expires_at = now + ACCESS_TOKEN_TTL
    row.refresh_expires_at = now + REFRESH_TOKEN_TTL
    return IssuedTokens(access, refresh)


def set_refresh_cookie(response: Response, refresh_token: str) -> None:
    response.set_cookie(
        REFRESH_COOKIE,
        refresh_token,
        max_age=int(REFRESH_TOKEN_TTL.total_seconds()),
        path=COOKIE_PATH,
        httponly=True,
        secure=get_settings().cookie_secure,
        samesite="lax",
    )


def clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(REFRESH_COOKIE, path=COOKIE_PATH, httponly=True,
                           secure=get_settings().cookie_secure, samesite="lax")


def revoke_all_sessions(db: Session, user_id: uuid.UUID, keep: uuid.UUID | None = None) -> None:
    """Signs the user out everywhere (password change/reset, deactivation).
    Live-view tokens and pending 2FA steps end with the sessions (LM-04)."""
    query = delete(UserSession).where(UserSession.user_id == user_id)
    if keep is not None:
        query = query.where(UserSession.id != keep)
    db.execute(query)
    db.execute(delete(MfaChallenge).where(MfaChallenge.user_id == user_id))
    db.execute(delete(StreamToken).where(StreamToken.user_id == user_id))


def revoke_password_links(db: Session, user_id: uuid.UUID) -> None:
    # Expired, not deleted: the rows still count toward the forgot-password limits.
    now = clock.now()
    db.execute(update(PasswordLink).where(PasswordLink.user_id == user_id, PasswordLink.used_at.is_(None),
                                          PasswordLink.expires_at > now).values(expires_at=now))


def supabase_access_token(db: Session, supabase: SupabaseClient, row: UserSession) -> str:
    """A valid Supabase access token for this session (refreshed when close to expiry)."""
    access = decrypt_session_secret(row.supabase_access_enc) if row.supabase_access_enc else None
    refresh = decrypt_session_secret(row.supabase_refresh_enc) if row.supabase_refresh_enc else None
    fresh_enough = row.supabase_expires_at and row.supabase_expires_at - clock.now() > timedelta(minutes=2)
    if access and fresh_enough:
        return access
    if not refresh:
        raise unauthorized("Please sign in again to change two-factor authentication.")
    try:
        supa = supabase.refresh(refresh)
    except SupabaseError as exc:
        raise unauthorized("Please sign in again to change two-factor authentication.") from exc
    except SupabaseUnavailable as exc:
        raise ApiError(503, "SERVER_ERROR", "The sign-in service is not available right now.") from exc
    _store_supabase(row, supa)
    db.commit()
    return supa.access_token


def save_supabase_session(row: UserSession, supa: SupaSession) -> None:
    _store_supabase(row, supa)


# ---------------------------------------------------------------------------
# Who is calling (UP-03)
# ---------------------------------------------------------------------------


@dataclass
class Caller:
    user: Profile
    session: UserSession


def bearer_token(request: Request) -> str:
    header = request.headers.get("Authorization", "")
    return header[7:] if header.startswith("Bearer ") else ""


def current_caller(request: Request, db: Annotated[Session, Depends(get_db)]) -> Caller:
    token = bearer_token(request)
    if not token:
        raise unauthorized()
    row = db.scalar(select(UserSession).where(UserSession.access_token_hash == hash_token(token)))
    if row is None or row.access_expires_at <= clock.now():
        raise unauthorized()
    user = db.get(Profile, row.user_id)
    if user is None or user.status != "active":
        raise unauthorized()
    return Caller(user, row)


def _role(role: str):  # type: ignore[no-untyped-def]
    def check(caller: Annotated[Caller, Depends(current_caller)]) -> Profile:
        if caller.user.role != role:
            raise forbidden()
        return caller.user

    return check


def any_user(caller: Annotated[Caller, Depends(current_caller)]) -> Profile:
    return caller.user


CurrentCaller = Annotated[Caller, Depends(current_caller)]
AnyUser = Annotated[Profile, Depends(any_user)]
Admin = Annotated[Profile, Depends(_role("Administrator"))]
HomeownerUser = Annotated[Profile, Depends(_role("Homeowner"))]
Db = Annotated[Session, Depends(get_db)]


# ---------------------------------------------------------------------------
# Lockout (UP-08): 5 wrong passwords or 2FA codes lock the account for 15 minutes
# ---------------------------------------------------------------------------


def locked_error(user: Profile) -> ApiError:
    return ApiError(
        423,
        "ACCOUNT_LOCKED",
        "This account is temporarily locked after too many failed sign-in attempts.",
        {"locked_until": clock.iso(user.locked_until)},
    )


def check_locked(user: Profile) -> None:
    if user.locked_until is None:
        return
    if user.locked_until > clock.now():
        raise locked_error(user)
    # The lock has run out: start counting again.
    user.locked_until = None
    user.failed_login_count = 0


def record_failure(db: Session, user: Profile) -> ApiError | None:
    """Counts a wrong password or code. On the 5th the account locks and pending 2FA steps end."""
    user.failed_login_count += 1
    if user.failed_login_count < MAX_FAILED_LOGINS:
        return None
    user.failed_login_count = 0
    user.locked_until = clock.now() + LOCK_DURATION
    db.execute(delete(MfaChallenge).where(MfaChallenge.user_id == user.id))
    return locked_error(user)


def record_success(user: Profile) -> None:
    user.failed_login_count = 0
    user.locked_until = None
