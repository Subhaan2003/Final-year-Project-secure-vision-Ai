"""UP-01 login/logout, UP-07 forgot/reset password, UP-08 lockout, UP-10 2FA login step."""

from typing import Annotated

from fastapi import APIRouter, Cookie, Depends, Request, Response
from fastapi.responses import JSONResponse
from sqlalchemy import select

from app import clock
from app.auth import (
    MFA_TOKEN_TTL,
    REFRESH_COOKIE,
    Db,
    bearer_token,
    check_locked,
    clear_refresh_cookie,
    create_session,
    record_failure,
    record_success,
    revoke_all_sessions,
    rotate_session,
    set_refresh_cookie,
)
from app.crypto import decrypt_session_secret, encrypt_session_secret, hash_token, new_token
from app.errors import ApiError, service_unavailable, unauthorized, validation_error
from app.mailer import send_password_link
from app.models import LoginAttempt, MfaChallenge, PasswordLink, Profile, UserSession
from app.schemas import (
    ForgotPasswordRequest,
    LoginOk,
    LoginRequest,
    LoginTotpRequired,
    PasswordTokenInfo,
    ResetPasswordRequest,
    TokenRequest,
    TokenResponse,
    TotpLoginRequest,
    email,
    password_problem,
)
from app.supabase import SupabaseClient, SupabaseError, SupabaseUnavailable, SupaSession, get_supabase
from app.views import to_user

router = APIRouter(tags=["auth"])
Supa = Annotated[SupabaseClient, Depends(get_supabase)]

# Supabase answers for "email or password is wrong" (and an invited user with no password yet).
WRONG_PASSWORD_CODES = {"invalid_credentials", "invalid_grant", "email_not_confirmed"}


def invalid_credentials() -> ApiError:
    return ApiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.")


def deactivated() -> ApiError:
    return ApiError(403, "ACCOUNT_DEACTIVATED", "This account has been deactivated. Please contact the administrator.")


def mfa_expired() -> ApiError:
    return ApiError(401, "MFA_EXPIRED", "Your sign-in attempt has expired. Please sign in again.")


def _ip(request: Request) -> str:
    return request.client.host if request.client else ""


def _attempt(db: Db, request: Request, user: Profile | None, mail: str, step: str, ok: bool, reason: str) -> None:
    db.add(LoginAttempt(user_id=user.id if user else None, email=mail[:254], step=step, success=ok,
                        reason=reason, ip=_ip(request)))


def _find_by_email(db: Db, mail: str) -> Profile | None:
    return db.scalar(select(Profile).where(Profile.email == mail.strip().lower()))


def _complete_login(db: Db, user: Profile, supa: SupaSession) -> JSONResponse:
    tokens = create_session(db, user, supa)
    db.commit()
    body = LoginOk(access_token=tokens.access_token, expires_in=900, user=to_user(user))
    response = JSONResponse(body.model_dump())
    set_refresh_cookie(response, tokens.refresh_token)
    return response


def _fail(db: Db, request: Request, user: Profile, step: str, error: ApiError) -> ApiError:
    """Counts a failure toward the lockout and returns the error to raise."""
    locked = record_failure(db, user)
    _attempt(db, request, user, user.email, step, False, "locked" if locked else error.code.lower())
    db.commit()
    return locked or error


@router.post("/auth/login", response_model=LoginOk | LoginTotpRequired)
def login(body: LoginRequest, request: Request, db: Db, supabase: Supa) -> JSONResponse:
    fields = {}
    if not body.email.strip():
        fields["email"] = "Email is required."
    if not body.password:
        fields["password"] = "Password is required."  # noqa: S105 - a message, not a password
    if fields:
        raise validation_error(fields)

    user = _find_by_email(db, body.email)
    if user is None:
        _attempt(db, request, None, body.email.strip().lower(), "password", False, "unknown_email")
        db.commit()
        raise invalid_credentials()
    check_locked(user)

    try:
        supa = supabase.sign_in_password(user.email, body.password)
    except SupabaseError as exc:
        if exc.code == "user_banned":
            raise deactivated() from exc
        if exc.code in WRONG_PASSWORD_CODES or exc.status in (400, 401):
            raise _fail(db, request, user, "password", invalid_credentials()) from exc
        raise service_unavailable() from exc
    except SupabaseUnavailable as exc:
        raise service_unavailable() from exc

    if user.status == "deactivated":
        supabase.logout(supa.access_token)
        raise deactivated()

    if supa.verified_factor_ids:
        # 2FA is on: password was right, now the code (the failure count resets only after it).
        mfa_token = new_token()
        db.add(MfaChallenge(
            user_id=user.id,
            token_hash=hash_token(mfa_token),
            factor_id=supa.verified_factor_ids[0],
            supabase_access_enc=encrypt_session_secret(supa.access_token),
            supabase_refresh_enc=encrypt_session_secret(supa.refresh_token),
            expires_at=clock.now() + MFA_TOKEN_TTL,
        ))
        if not user.totp_enabled:  # keep our copy in step with Supabase
            user.totp_enabled, user.totp_factor_id = True, supa.verified_factor_ids[0]
        db.commit()
        return JSONResponse(LoginTotpRequired(mfa_token=mfa_token).model_dump())

    if user.totp_enabled:  # turned off in the Supabase dashboard
        user.totp_enabled, user.totp_factor_id = False, None
    record_success(user)
    _attempt(db, request, user, user.email, "password", True, "")
    return _complete_login(db, user, supa)


@router.post("/auth/login/totp", response_model=LoginOk)
def login_totp(body: TotpLoginRequest, request: Request, db: Db, supabase: Supa) -> JSONResponse:
    pending = db.scalar(select(MfaChallenge).where(MfaChallenge.token_hash == hash_token(body.mfa_token)))
    if pending is None or pending.expires_at <= clock.now():
        raise mfa_expired()
    user = db.get(Profile, pending.user_id)
    access = decrypt_session_secret(pending.supabase_access_enc)
    if user is None or user.status != "active" or access is None:
        raise mfa_expired()
    check_locked(user)

    code = body.code.strip()
    try:
        if not (code.isdigit() and len(code) == 6):
            raise SupabaseError(422, "mfa_verification_failed")
        supa = supabase.mfa_challenge_and_verify(access, pending.factor_id, code)
    except SupabaseError as exc:
        if exc.status == 401:  # the Supabase session behind this attempt ended
            raise mfa_expired() from exc
        # Wrong codes count toward the same 5-attempt lockout as passwords.
        raise _fail(db, request, user, "totp",
                    ApiError(401, "INVALID_TOTP_CODE", "The code is not correct.")) from exc
    except SupabaseUnavailable as exc:
        raise service_unavailable() from exc

    db.delete(pending)
    record_success(user)
    _attempt(db, request, user, user.email, "totp", True, "")
    return _complete_login(db, user, supa)


@router.post("/auth/refresh", response_model=TokenResponse)
def refresh(db: Db, sv_refresh: Annotated[str | None, Cookie(alias=REFRESH_COOKIE)] = None) -> JSONResponse:
    row = db.scalar(select(UserSession).where(UserSession.refresh_token_hash == hash_token(sv_refresh or "")))
    user = db.get(Profile, row.user_id) if row else None
    if row is None or row.refresh_expires_at <= clock.now() or user is None or user.status != "active":
        raise unauthorized("Please sign in.")
    tokens = rotate_session(row)
    db.commit()
    response = JSONResponse(TokenResponse(access_token=tokens.access_token, expires_in=900).model_dump())
    set_refresh_cookie(response, tokens.refresh_token)
    return response


@router.post("/auth/logout", status_code=204)
def logout(request: Request, db: Db, supabase: Supa,
           sv_refresh: Annotated[str | None, Cookie(alias=REFRESH_COOKIE)] = None) -> Response:
    hashes = [hash_token(t) for t in (sv_refresh, bearer_token(request)) if t]
    rows = db.scalars(select(UserSession).where(
        (UserSession.refresh_token_hash.in_(hashes)) | (UserSession.access_token_hash.in_(hashes))
    )).all()
    for row in rows:
        access = decrypt_session_secret(row.supabase_access_enc) if row.supabase_access_enc else None
        if access:
            supabase.logout(access)
        db.delete(row)
    db.commit()
    response = Response(status_code=204)
    clear_refresh_cookie(response)
    return response


# ---------------------------------------------------------------------------
# Password links (UP-07, and the UP-02 set-password link)
# ---------------------------------------------------------------------------


def _usable_link(db: Db, token: str) -> tuple[PasswordLink, Profile]:
    link = db.scalar(select(PasswordLink).where(PasswordLink.token_hash == hash_token(token))) if token else None
    if link is None:
        raise ApiError(400, "TOKEN_INVALID", "This link is not valid.")
    if link.used_at is not None or link.expires_at <= clock.now():
        raise ApiError(410, "TOKEN_EXPIRED", "This link has expired or has already been used.")
    user = db.get(Profile, link.user_id)
    if user is None or user.status == "deactivated":
        raise ApiError(400, "TOKEN_INVALID", "This link is not valid.")
    return link, user


@router.post("/auth/password/forgot", status_code=202)
def forgot_password(body: ForgotPasswordRequest, db: Db, supabase: Supa) -> Response:
    try:
        mail = email(body.email)
    except ValueError as exc:
        raise validation_error({"email": "Enter a valid email address."}) from exc
    user = _find_by_email(db, mail)
    # Same answer whether or not the account exists (no account enumeration).
    if user is not None and user.status != "deactivated":
        try:
            send_password_link(db, supabase, user, "set" if user.status == "invited" else "reset")
            db.commit()
        except (SupabaseError, SupabaseUnavailable):
            db.rollback()  # still the same answer
    return Response(status_code=202)


@router.post("/auth/password/verify", response_model=PasswordTokenInfo)
def verify_password_token(body: TokenRequest, db: Db) -> PasswordTokenInfo:
    link, user = _usable_link(db, body.token)
    return PasswordTokenInfo(purpose=link.purpose, email=user.email)


@router.post("/auth/password/reset", status_code=204)
def reset_password(body: ResetPasswordRequest, db: Db, supabase: Supa) -> Response:
    link, user = _usable_link(db, body.token)
    problem = password_problem(body.new_password)
    if problem:
        raise validation_error({"new_password": problem})
    try:
        # Supabase checks its own copy of the token (single use) ...
        supa = supabase.verify_token_hash(link.supabase_type, body.token)
        # ... then the new password is stored by Supabase Auth (we never store passwords).
        supabase.admin_update_user(str(user.id), {"password": body.new_password, "email_confirm": True})
    except SupabaseError as exc:
        if exc.code in ("weak_password", "same_password"):
            raise validation_error({"new_password": exc.message or "Choose a different password."}) from exc
        link.used_at = clock.now()
        db.commit()
        raise ApiError(410, "TOKEN_EXPIRED", "This link has expired or has already been used.") from exc
    except SupabaseUnavailable as exc:
        raise service_unavailable() from exc
    supabase.logout(supa.access_token)

    now = clock.now()
    link.used_at = now
    if user.status == "invited":
        user.status = "active"
    user.password_set_at = now
    user.failed_login_count = 0
    user.locked_until = None
    revoke_all_sessions(db, user.id)
    db.commit()
    return Response(status_code=204)

