"""In-app alerts about events (NA-01..NA-07). There is no email and no push."""

from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app import clock
from app.events import event_label
from app.models import AlertCooldown, Camera, Event, Notification, NotificationSettings, Profile, Property
from app.schemas import EVENT_TYPES, NotificationOut, NotificationSettingsOut
from app.views import platform_settings

# Same words as EVENT_LABELS in web/src/lib/api/preview-types.ts.
EVENT_LABELS = {
    "person": "Potential person",
    "zone_entry": "Potential zone entry",
    "line_crossing": "Potential line crossing",
    "loitering": "Potential loitering",
    "face_obscured": "Face obscured (for review)",
    "fire_smoke": "Potential fire or smoke",
}


def _wanted(settings: NotificationSettings | None, event: Event) -> bool:
    return settings is None or (settings.by_type.get(event.type, True)
                                and settings.by_camera.get(str(event.camera_id), True))


def _cooldown_over(db: Session, event: Event) -> bool:
    """Decides and starts the next cooldown in one statement, so two events at once cannot both pass.
    It counts from when the server received the events: a backlog after an internet failure is one alert."""
    cooldown = timedelta(minutes=platform_settings(db).alert_cooldown_minutes)
    row = insert(AlertCooldown).values(camera_id=event.camera_id, event_type=event.type,
                                       last_alert_at=event.received_at)
    started = db.execute(row.on_conflict_do_update(
        index_elements=[AlertCooldown.camera_id, AlertCooldown.event_type],
        set_={"last_alert_at": row.excluded.last_alert_at},
        where=AlertCooldown.last_alert_at <= event.received_at - cooldown,
    ).returning(AlertCooldown.camera_id))
    return started.first() is not None


def alert_about(db: Session, event: Event) -> None:
    """Call it for a newly saved event, before the commit: both are saved, or neither."""
    user_id = db.scalar(select(Property.owner_id).where(Property.id == event.property_id))
    if user_id is None or not _wanted(db.get(NotificationSettings, user_id), event):
        return
    if _cooldown_over(db, event):
        db.add(Notification(user_id=user_id, event_id=event.id, created_at=event.received_at))


def to_notification(n: Notification) -> NotificationOut:
    e = n.event
    return NotificationOut(
        id=str(n.id), event_id=event_label(e), event_type=e.type, camera_name=e.camera_name,
        title=f"{EVENT_LABELS[e.type]} at {e.camera_name}", occurred_at=clock.iso(e.occurred_at) or "",
        created_at=clock.iso(n.created_at) or "", simulated=e.simulated, read=n.read_at is not None,
    )


def own_camera_ids(db: Session, owner: Profile) -> set[str]:
    return {str(i) for i in db.scalars(select(Camera.id).join(Property, Property.id == Camera.property_id)
                                       .where(Property.owner_id == owner.id))}


def to_settings(db: Session, owner: Profile) -> NotificationSettingsOut:
    saved = db.get(NotificationSettings, owner.id, populate_existing=True)
    cameras = own_camera_ids(db, owner)  # leaves out cameras that were removed since
    return NotificationSettingsOut(
        by_type={t: saved.by_type.get(t, True) if saved else True for t in EVENT_TYPES},
        by_camera={c: on for c, on in saved.by_camera.items() if c in cameras} if saved else {},
        cooldown_minutes=platform_settings(db).alert_cooldown_minutes,
    )
