"""In-app notifications of the signed-in Homeowner, and which ones they want (NA-01..NA-07)."""

from typing import Annotated

from fastapi import APIRouter, Query
from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert

from app import clock
from app.auth import Db, HomeownerUser
from app.cameras import parse_id
from app.errors import not_found, validation_error
from app.models import Notification, NotificationSettings
from app.notifications import own_camera_ids, to_notification, to_settings
from app.schemas import (
    EVENT_TYPES,
    NotificationOut,
    NotificationPage,
    NotificationSettingsOut,
    NotificationSettingsRequest,
    ReadRequest,
)

router = APIRouter(tags=["notifications"])


@router.get("/notifications", response_model=NotificationPage)
def list_notifications(
    owner: HomeownerUser, db: Db,
    unread: bool = False,
    page: Annotated[int, Query(ge=1, le=1_000_000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> NotificationPage:
    """Newest first, by the time the alert arrived. `unread` in the answer counts all unread ones."""
    mine = Notification.user_id == owner.id
    waiting = db.scalar(select(func.count()).select_from(Notification).where(mine, Notification.read_at.is_(None))) or 0
    query = select(Notification).where(mine)
    if unread:
        query = query.where(Notification.read_at.is_(None))
        total = waiting
    else:
        total = db.scalar(select(func.count()).select_from(Notification).where(mine)) or 0
    rows = db.scalars(query.order_by(Notification.created_at.desc(), Notification.event_id.desc())
                      .offset((page - 1) * page_size).limit(page_size))
    return NotificationPage(items=[to_notification(n) for n in rows], total=total, page=page, page_size=page_size,
                            unread=waiting)


@router.post("/notifications/read-all", status_code=204)
def read_all(owner: HomeownerUser, db: Db) -> None:
    db.execute(update(Notification).where(Notification.user_id == owner.id, Notification.read_at.is_(None))
               .values(read_at=clock.now()))
    db.commit()


@router.post("/notifications/{notification_id}/read", response_model=NotificationOut)
def set_read(owner: HomeownerUser, db: Db, notification_id: str, body: ReadRequest) -> NotificationOut:
    key = parse_id(notification_id)
    item = db.get(Notification, key) if key else None
    if item is None or item.user_id != owner.id:
        raise not_found()
    item.read_at = clock.now() if body.read else None
    db.commit()
    return to_notification(item)


@router.get("/notification-settings", response_model=NotificationSettingsOut)
def get_settings(owner: HomeownerUser, db: Db) -> NotificationSettingsOut:
    return to_settings(db, owner)


@router.put("/notification-settings", response_model=NotificationSettingsOut)
def save_settings(owner: HomeownerUser, db: Db, body: NotificationSettingsRequest) -> NotificationSettingsOut:
    if set(body.by_type) != set(EVENT_TYPES) or not set(body.by_camera) <= own_camera_ids(db, owner):
        raise validation_error({"settings": "Some settings are invalid."})
    values = {"by_type": body.by_type, "by_camera": body.by_camera, "updated_at": clock.now()}
    db.execute(insert(NotificationSettings).values(user_id=owner.id, **values)
               .on_conflict_do_update(index_elements=[NotificationSettings.user_id], set_=values))
    db.commit()
    return to_settings(db, owner)
