"""UP-05 profile and password, UP-10 two-factor authentication, LM-06 live layout."""

from typing import Annotated, Any

from fastapi import APIRouter, Body, Depends, Response

from app import clock
from app.auth import (
    AnyUser,
    CurrentCaller,
    Db,
    revoke_all_sessions,
    save_supabase_session,
    supabase_access_token,
)
from app.errors import ApiError, service_unavailable, validation_error
from app.models import UserPreferences
from app.schemas import (
    ChangePasswordRequest,
    DisableTotpRequest,
    MeResponse,
    PreferencesRequest,
    TotpCodeRequest,
    TotpSetupResponse,
    full_name,
    optional_phone,
    password_problem,
    phone,
)
from app.supabase import SupabaseClient, SupabaseError, SupabaseUnavailable, get_supabase
from app.views import me_response

router = APIRouter(tags=["me"])
Supa = Annotated[SupabaseClient, Depends(get_supabase)]


@router.get("/me", response_model=MeResponse)
def get_me(user: AnyUser, db: Db) -> MeResponse:
    return me_response(db, user)


@router.patch("/me", response_model=MeResponse)
def update_me(user: AnyUser, db: Db, body: Annotated[dict[str, Any], Body()]) -> MeResponse:
    if "email" in body:
        raise validation_error({"email": "Only an Administrator can change your email address."})
    fields: dict[str, str] = {}
    values: dict[str, str] = {}
    for key, value in body.items():
        if key not in ("full_name", "phone"):
            fields[key] = "This field is not allowed."
            continue
        try:
            if key == "full_name":
                values[key] = full_name(value)
            else:  # phone is required for Homeowners, optional for Administrators
                values[key] = phone(value) if user.role == "Homeowner" else optional_phone(value)
        except ValueError as exc:
            fields[key] = str(exc)
    if fields:
        raise validation_error(fields)
    for key, value in values.items():
        setattr(user, key, value)
    user.updated_at = clock.now()
    db.commit()
    return me_response(db, user)


def _check_password(supabase: SupabaseClient, email: str, password: str) -> str | None:
    """Signs in once to check a password. Returns that temporary Supabase access token, or None."""
    try:
        return supabase.sign_in_password(email, password).access_token
    except SupabaseError:
        return None
    except SupabaseUnavailable as exc:
        raise service_unavailable() from exc


@router.post("/me/password", status_code=204)
def change_password(caller: CurrentCaller, db: Db, supabase: Supa, body: ChangePasswordRequest) -> Response:
    user = caller.user
    current = body.current_password if isinstance(body.current_password, str) else ""
    temp = _check_password(supabase, user.email, current) if current else None
    if temp is None:
        message = "Your current password is not correct."
        raise ApiError(400, "INVALID_CURRENT_PASSWORD", message, {"fields": {"current_password": message}})
    supabase.logout(temp)
    problem = password_problem(body.new_password)
    if problem:
        raise validation_error({"new_password": problem})
    if body.new_password == current:
        raise validation_error({"new_password": "Choose a password different from your current one."})
    try:
        supabase.admin_update_user(str(user.id), {"password": body.new_password})
    except SupabaseError as exc:
        raise validation_error({"new_password": exc.message or "Choose a different password."}) from exc
    except SupabaseUnavailable as exc:
        raise service_unavailable() from exc
    user.password_set_at = clock.now()
    # Stay signed in here; every other session must sign in again.
    revoke_all_sessions(db, user.id, keep=caller.session.id)
    db.commit()
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# UP-10: Supabase TOTP MFA, proxied (the browser never talks to Supabase)
# ---------------------------------------------------------------------------


def _remove_unverified_factors(supabase: SupabaseClient, user_id: str) -> None:
    for factor in supabase.admin_list_factors(user_id):
        if factor.get("status") != "verified":
            supabase.admin_delete_factor(user_id, str(factor["id"]))


@router.post("/me/totp/setup", response_model=TotpSetupResponse)
def totp_setup(caller: CurrentCaller, db: Db, supabase: Supa) -> TotpSetupResponse:
    user = caller.user
    if user.totp_enabled:
        raise ApiError(409, "CONFLICT", "Two-factor authentication is already on.")
    access = supabase_access_token(db, supabase, caller.session)
    try:
        _remove_unverified_factors(supabase, str(user.id))  # an earlier setup that was never confirmed
        enrollment = supabase.mfa_enroll(access)
    except SupabaseUnavailable as exc:
        raise service_unavailable() from exc
    except SupabaseError as exc:
        raise ApiError(409, "CONFLICT", "Two-factor authentication could not be started. Please try again.") from exc
    user.totp_pending_factor_id = enrollment.factor_id
    db.commit()
    return TotpSetupResponse(secret=enrollment.secret, otpauth_uri=enrollment.uri)


@router.post("/me/totp/enable", response_model=MeResponse)
def totp_enable(caller: CurrentCaller, db: Db, supabase: Supa, body: TotpCodeRequest) -> MeResponse:
    user = caller.user
    if user.totp_enabled:
        raise ApiError(409, "CONFLICT", "Two-factor authentication is already on.")
    if not user.totp_pending_factor_id:
        raise ApiError(409, "CONFLICT", "Start the setup again to get a new QR code.")
    access = supabase_access_token(db, supabase, caller.session)
    code = body.code.strip()
    try:
        if not (code.isdigit() and len(code) == 6):
            raise SupabaseError(422, "mfa_verification_failed")
        supa = supabase.mfa_challenge_and_verify(access, user.totp_pending_factor_id, code)
    except SupabaseError as exc:
        if exc.code in ("mfa_factor_not_found", "not_found") or exc.status == 404:
            user.totp_pending_factor_id = None
            db.commit()
            raise ApiError(409, "CONFLICT", "Start the setup again to get a new QR code.") from exc
        raise ApiError(400, "INVALID_TOTP_CODE", "The code is not correct.", {
            "fields": {"code": "The code is not correct. Check the time on your phone and try again."}
        }) from exc
    except SupabaseUnavailable as exc:
        raise service_unavailable() from exc
    user.totp_factor_id = user.totp_pending_factor_id
    user.totp_pending_factor_id = None
    user.totp_enabled = True
    save_supabase_session(caller.session, supa)  # the session is now aal2 in Supabase
    db.commit()
    return me_response(db, user)


@router.post("/me/totp/disable", response_model=MeResponse)
def totp_disable(user: AnyUser, db: Db, supabase: Supa, body: DisableTotpRequest) -> MeResponse:
    if not user.totp_enabled or not user.totp_factor_id:
        raise ApiError(409, "CONFLICT", "Two-factor authentication is already off.")
    temp = _check_password(supabase, user.email, body.password) if body.password else None
    if temp is None:
        raise ApiError(400, "VALIDATION_ERROR", "Check your password and code.",
                       {"fields": {"password": "Your password is not correct."}})
    try:
        code = body.code.strip()
        if not (code.isdigit() and len(code) == 6):
            raise SupabaseError(422, "mfa_verification_failed")
        supa = supabase.mfa_challenge_and_verify(temp, user.totp_factor_id, code)
        supabase.logout(supa.access_token)
    except SupabaseError as exc:
        supabase.logout(temp)
        raise ApiError(400, "VALIDATION_ERROR", "Check your password and code.",
                       {"fields": {"code": "The code is not correct."}}) from exc
    except SupabaseUnavailable as exc:
        raise service_unavailable() from exc
    try:
        supabase.admin_delete_factor(str(user.id), user.totp_factor_id)
    except SupabaseUnavailable as exc:
        raise service_unavailable() from exc
    except SupabaseError:
        pass  # already gone in Supabase
    user.totp_enabled = False
    user.totp_factor_id = None
    db.commit()
    return me_response(db, user)


@router.patch("/me/preferences", response_model=MeResponse)
def update_preferences(user: AnyUser, db: Db, body: PreferencesRequest) -> MeResponse:
    if body.live_layout not in ("1x1", "2x2"):
        raise validation_error({"live_layout": "Choose 1x1 or 2x2."})
    if user.preferences is None:
        user.preferences = UserPreferences(user_id=user.id)
    user.preferences.live_layout = body.live_layout
    db.commit()
    return me_response(db, user)


# ===== Sprint 1 Activity: S1-13 / KAN-60 =====
# Profile update and password change reference (non-executable; activity record only).
#
# @router.patch("/me")
# def update_me(user, db, body):
#     # Validate allowed profile fields.
#     # Update full_name and phone.
#     # Save changes in database.
#     ...
#
# @router.post("/me/password")
# def change_password(caller, db, supabase, body):
#     # Verify current password.
#     # Validate the new password.
#     # Reject the current password as the new password.
#     # Update password and revoke old sessions.
#     ...


# ===== Sprint 1 Activity: S1-18 / KAN-65 =====
# Two-factor authentication reference (non-executable; activity record only).
#
# @router.post("/me/totp/setup")
# def totp_setup(caller, db, supabase):
#     # Start MFA enrollment.
#     # Store pending factor information.
#     ...
#
# @router.post("/me/totp/enable")
# def totp_enable(caller, db, supabase, body):
#     # Verify the submitted authentication code.
#     # Enable two-factor authentication.
#     ...
#
# @router.post("/me/totp/disable")
# def totp_disable(user, db, supabase, body):
#     # Verify password and authentication code.
#     # Disable two-factor authentication.
#     ...
