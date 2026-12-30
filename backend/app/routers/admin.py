"""UP-02 Homeowner accounts, UP-09 reactivate, UP-10 2FA reset, UP-06 platform settings, audit log."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session

from app import clock
from app.audit import add_audit, diff, user_label
from app.auth import Admin, Db, revoke_all_sessions, revoke_password_links
from app.errors import ApiError, email_not_sent, not_found, service_unavailable
from app.mailer import EmailNotSent, deliver, link_email, new_password_link
from app.models import AuditEntry, MfaChallenge, Profile, UserPreferences
from app.schemas import (
    AuditEntryOut,
    AuditPage,
    CreateHomeownerRequest,
    Homeowner,
    HomeownerPage,
    PlatformSettingsOut,
    SystemHealthOut,
    UpdateHomeownerRequest,
    UpdateSettingsRequest,
)
from app.supabase import SupabaseClient, SupabaseError, SupabaseUnavailable, get_supabase
from app.system_health import system_health
from app.views import platform_settings, to_homeowner

router = APIRouter(prefix="/admin", tags=["admin"])
Supa = Annotated[SupabaseClient, Depends(get_supabase)]
PAGE_SIZE = 20
# Supabase "ban" for a deactivated account: about 100 years, lifted on reactivation.
BAN_FOREVER = "876000h"


def _email_taken() -> ApiError:
    message = "An account with this email already exists."
    return ApiError(409, "EMAIL_TAKEN", message, {"fields": {"email": message}})


def _homeowner(db: Session, id_: str) -> Profile:
    try:
        key = uuid.UUID(id_)
    except ValueError:
        raise not_found() from None
    user = db.get(Profile, key)
    if user is None or user.role != "Homeowner":
        raise not_found()
    return user


def _page(page: int | None) -> int:
    return max(1, page or 1)


@router.get("/homeowners", response_model=HomeownerPage)
def list_homeowners(
    _: Admin, db: Db,
    search: str = "", status: str | None = None, page: Annotated[int | None, Query()] = None,
) -> HomeownerPage:
    query = select(Profile).where(Profile.role == "Homeowner")
    if status:
        query = query.where(Profile.status == status)
    needle = search.strip().lower()
    if needle:
        like = f"%{needle.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_')}%"
        query = query.where(or_(func.lower(Profile.full_name).like(like), Profile.email.like(like),
                                func.lower(Profile.phone).like(like)))
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    p = _page(page)
    rows = db.scalars(query.order_by(Profile.created_at.desc(), Profile.full_name)
                      .offset((p - 1) * PAGE_SIZE).limit(PAGE_SIZE)).all()
    return HomeownerPage(items=[to_homeowner(u) for u in rows], total=total, page=p, page_size=PAGE_SIZE)


@router.post("/homeowners", response_model=Homeowner, status_code=201)
def create_homeowner(admin: Admin, db: Db, supabase: Supa, body: CreateHomeownerRequest) -> Homeowner:
    if db.scalar(select(Profile.id).where(Profile.email == body.email)):
        raise _email_taken()
    try:
        # Supabase creates the auth user and an invite token, but sends no email.
        link = supabase.admin_generate_link("invite", body.email)
    except SupabaseError as exc:
        if exc.code in ("email_exists", "user_already_exists") or exc.status == 422:
            raise _email_taken() from exc
        raise service_unavailable() from exc
    except SupabaseUnavailable as exc:
        raise service_unavailable() from exc
    user = Profile(id=uuid.UUID(link.user_id), role="Homeowner", full_name=body.full_name, email=body.email,
                   phone=body.phone, status="invited")
    user.preferences = UserPreferences(live_layout="2x2")
    db.add(user)
    db.flush()
    mail = link_email(db, user, "set", "invite", link.hashed_token)
    add_audit(db, admin, "homeowner.created", "user", str(user.id), user_label(user), body.model_dump())
    try:
        db.commit()
    except Exception:
        db.rollback()
        supabase.admin_delete_user(link.user_id)  # do not leave a half-created account
        raise
    try:
        deliver(mail)
    except EmailNotSent:  # the account is saved, so the link can be sent again
        raise email_not_sent(
            "The Homeowner account was created, but the set-password email could not be sent. "
            "Do not add them again: open the account in the Homeowners list and resend the link."
        ) from None
    return to_homeowner(user)


@router.get("/homeowners/{homeowner_id}", response_model=Homeowner)
def get_homeowner(_: Admin, db: Db, homeowner_id: str) -> Homeowner:
    return to_homeowner(_homeowner(db, homeowner_id))


@router.patch("/homeowners/{homeowner_id}", response_model=Homeowner)
def update_homeowner(admin: Admin, db: Db, supabase: Supa, homeowner_id: str,
                     body: UpdateHomeownerRequest) -> Homeowner:
    user = _homeowner(db, homeowner_id)
    changes = body.model_dump(exclude_none=True)
    if changes.get("email") and changes["email"] != user.email:
        other = db.scalar(select(Profile.id).where(Profile.email == changes["email"]))
        if other and other != user.id:
            raise _email_taken()
    before = {"full_name": user.full_name, "email": user.email, "phone": user.phone}
    details = diff(before, changes)
    if details:
        if "email" in details:
            try:
                supabase.admin_update_user(str(user.id), {"email": changes["email"], "email_confirm": True})
            except SupabaseError as exc:
                raise _email_taken() from exc
            except SupabaseUnavailable as exc:
                raise service_unavailable() from exc
        for key, value in changes.items():
            setattr(user, key, value)
        user.updated_at = clock.now()
        add_audit(db, admin, "homeowner.updated", "user", str(user.id), user_label(user), details)
        db.commit()
    return to_homeowner(user)


@router.post("/homeowners/{homeowner_id}/deactivate", response_model=Homeowner)
def deactivate(admin: Admin, db: Db, supabase: Supa, homeowner_id: str) -> Homeowner:
    user = _homeowner(db, homeowner_id)
    if user.status == "deactivated":
        raise ApiError(409, "CONFLICT", "This account is already deactivated.")
    try:  # Supabase refuses sign-in too (defence in depth)
        supabase.admin_update_user(str(user.id), {"ban_duration": BAN_FOREVER})
    except SupabaseUnavailable as exc:
        raise service_unavailable() from exc
    user.status = "deactivated"
    revoke_all_sessions(db, user.id)
    revoke_password_links(db, user.id)  # outstanding set/reset links stop working
    add_audit(db, admin, "homeowner.deactivated", "user", str(user.id), user_label(user))
    db.commit()
    return to_homeowner(user)


@router.post("/homeowners/{homeowner_id}/reactivate", response_model=Homeowner)
def reactivate(admin: Admin, db: Db, supabase: Supa, homeowner_id: str) -> Homeowner:
    user = _homeowner(db, homeowner_id)
    if user.status != "deactivated":
        raise ApiError(409, "CONFLICT", "This account is not deactivated.")
    try:
        supabase.admin_update_user(str(user.id), {"ban_duration": "none"})
    except SupabaseUnavailable as exc:
        raise service_unavailable() from exc
    # Back to active, or to invited if they never set a password.
    user.status = "active" if user.password_set_at else "invited"
    user.failed_login_count = 0
    user.locked_until = None
    add_audit(db, admin, "homeowner.reactivated", "user", str(user.id), user_label(user))
    db.commit()
    return to_homeowner(user)


@router.post("/homeowners/{homeowner_id}/reset-2fa", response_model=Homeowner)
def reset_two_factor(admin: Admin, db: Db, supabase: Supa, homeowner_id: str) -> Homeowner:
    user = _homeowner(db, homeowner_id)
    if not user.totp_enabled:
        raise ApiError(409, "CONFLICT", "Two-factor authentication is already off for this account.")
    try:  # recovery for a lost phone: remove every authenticator factor in Supabase
        for factor in supabase.admin_list_factors(str(user.id)):
            supabase.admin_delete_factor(str(user.id), str(factor["id"]))
    except SupabaseUnavailable as exc:
        raise service_unavailable() from exc
    user.totp_enabled = False
    user.totp_factor_id = None
    user.totp_pending_factor_id = None
    db.execute(delete(MfaChallenge).where(MfaChallenge.user_id == user.id))
    add_audit(db, admin, "homeowner.2fa_reset", "user", str(user.id), user_label(user))
    db.commit()
    return to_homeowner(user)


@router.post("/homeowners/{homeowner_id}/send-password-link", status_code=204)
def resend_password_link(admin: Admin, db: Db, supabase: Supa, homeowner_id: str) -> Response:
    user = _homeowner(db, homeowner_id)
    if user.status != "invited":
        raise ApiError(409, "CONFLICT", "This Homeowner has already set a password. They can use “Forgot password”.")
    try:
        mail = new_password_link(db, supabase, user, "set")
    except (SupabaseError, SupabaseUnavailable) as exc:
        raise service_unavailable() from exc
    db.commit()
    try:
        deliver(mail)
    except EmailNotSent:
        raise email_not_sent("The set-password email could not be sent. Please try again in a few minutes.") from None
    add_audit(db, admin, "homeowner.password_link_sent", "user", str(user.id), user_label(user))
    db.commit()
    return Response(status_code=204)


@router.get("/audit-log", response_model=AuditPage)
def audit_log(_: Admin, db: Db, target_id: str | None = None,
              page: Annotated[int | None, Query()] = None) -> AuditPage:
    query = select(AuditEntry)
    if target_id:
        query = query.where(AuditEntry.target_id == target_id)
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    p = _page(page)
    rows = db.scalars(query.order_by(AuditEntry.at.desc()).offset((p - 1) * PAGE_SIZE).limit(PAGE_SIZE)).all()
    items = [
        AuditEntryOut(
            id=str(e.id), at=clock.iso(e.at) or "", actor_id=str(e.actor_id or ""), actor_name=e.actor_name,
            action=e.action, target_type=e.target_type,
            target_id=e.target_id, target_label=e.target_label, details=e.details,
        )
        for e in rows
    ]
    return AuditPage(items=items, total=total, page=p, page_size=PAGE_SIZE)


def _settings_out(db: Session) -> PlatformSettingsOut:
    s = platform_settings(db)
    by = db.get(Profile, s.updated_by) if s.updated_by else None
    return PlatformSettingsOut(
        retention_days=s.retention_days,
        session_idle_timeout_minutes=s.session_idle_timeout_minutes,
        alert_cooldown_minutes=s.alert_cooldown_minutes,
        updated_at=clock.iso(s.updated_at) or "",
        updated_by_name=by.full_name if by else None,
    )


@router.get("/system-health", response_model=SystemHealthOut)
def get_system_health(_: Admin, db: Db) -> SystemHealthOut:
    """DR-04: only measured values. null means that it was never reported."""
    return system_health(db)


@router.get("/settings", response_model=PlatformSettingsOut)
def get_settings_(_: Admin, db: Db) -> PlatformSettingsOut:
    return _settings_out(db)


@router.patch("/settings", response_model=PlatformSettingsOut)
def update_settings(admin: Admin, db: Db, body: UpdateSettingsRequest) -> PlatformSettingsOut:
    s = platform_settings(db)
    before = {k: getattr(s, k) for k in ("retention_days", "session_idle_timeout_minutes", "alert_cooldown_minutes")}
    changes = diff(before, body.model_dump(exclude_none=True))
    if changes:
        for key, change in changes.items():
            setattr(s, key, change["to"])
        s.updated_at = clock.now()
        s.updated_by = admin.id
        add_audit(db, admin, "settings.updated", "settings", None, "Platform settings", changes)
        db.commit()
    return _settings_out(db)
