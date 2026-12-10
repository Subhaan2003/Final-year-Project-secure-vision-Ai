"""Turns database rows into the response shapes of web/src/lib/api/types.ts."""

from sqlalchemy.orm import Session

from app import clock
from app.models import PlatformSettings, Profile, Property
from app.schemas import Homeowner, MeResponse, Preferences, PropertyOut, User


def to_user(u: Profile) -> User:
    return User(
        id=str(u.id),
        role=u.role,
        full_name=u.full_name,
        email=u.email,
        phone=u.phone,
        status=u.status,
        totp_enabled=u.totp_enabled,
        created_at=clock.iso(u.created_at) or "",
    )


def to_homeowner(u: Profile) -> Homeowner:
    locked = u.locked_until if u.locked_until and u.locked_until > clock.now() else None
    return Homeowner(**to_user(u).model_dump(), locked_until=clock.iso(locked))


def platform_settings(db: Session) -> PlatformSettings:
    row = db.get(PlatformSettings, 1)
    if row is None:  # created by the migration; recreated if someone deleted it
        row = PlatformSettings(id=1)
        db.add(row)
        db.flush()
    return row


def me_response(db: Session, u: Profile) -> MeResponse:
    layout = u.preferences.live_layout if u.preferences else "2x2"
    return MeResponse(
        user=to_user(u),
        preferences=Preferences(live_layout=layout),
        session_idle_timeout_minutes=platform_settings(db).session_idle_timeout_minutes,
    )


def to_property(p: Property) -> PropertyOut:
    return PropertyOut(
        id=str(p.id),
        name=p.name,
        address=p.address,
        city=p.city,
        created_at=clock.iso(p.created_at) or "",
        updated_at=clock.iso(p.updated_at) or "",
    )
