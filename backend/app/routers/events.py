"""Security events and their review (EE-01..04, EE-07, EE-09, SA-07, FS-07), for the signed-in Homeowner."""

from typing import Annotated, Literal

from fastapi import APIRouter, Query
from pydantic import AwareDatetime
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app import clock
from app.auth import Db, HomeownerUser
from app.cameras import own_camera, own_zone
from app.errors import not_found, validation_error
from app.events import FALSE_ALARM_REASONS, own_event, to_event
from app.models import Event, Profile, Property
from app.schemas import EventOut, EventPage, EventType, ReviewRequest
from app.views import platform_settings

router = APIRouter(prefix="/events", tags=["events"])


def _own_event(db: Session, owner: Profile, event_id: str, *, lock: bool = False) -> Event:
    event = own_event(db, owner, event_id, lock=lock)
    if event is None:
        raise not_found()
    return event


@router.get("", response_model=EventPage)
def list_events(
    owner: HomeownerUser, db: Db,
    type: EventType | None = None,
    camera_id: str | None = None,
    zone_id: str | None = None,
    from_: Annotated[AwareDatetime | None, Query(alias="from", description="Inclusive, with a time zone")] = None,
    to: Annotated[AwareDatetime | None, Query(description="Exclusive, with a time zone")] = None,
    reviewed: Literal["yes", "no"] | None = None,
    sort: Literal["newest", "oldest", "confidence"] = "newest",
    page: Annotated[int, Query(ge=1, le=1_000_000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> EventPage:
    where = [Property.owner_id == owner.id]
    if type:
        where.append(Event.type == type)
    if camera_id:
        where.append(Event.camera_id == own_camera(db, owner, camera_id).id)
    if zone_id:
        where.append(Event.zone_id == own_zone(db, owner, zone_id).id)
    if from_:
        where.append(Event.occurred_at >= from_)
    if to:
        where.append(Event.occurred_at < to)
    if reviewed:
        where.append(Event.review_status != "unreviewed" if reviewed == "yes" else Event.review_status == "unreviewed")
    # The id last, so events with the same time never move between pages.
    order = {
        "newest": (Event.occurred_at.desc(), Event.id.desc()),
        "oldest": (Event.occurred_at, Event.id),
        "confidence": (Event.confidence.desc(), Event.occurred_at.desc(), Event.id.desc()),
    }[sort]
    own = select(Event).join(Property, Property.id == Event.property_id).where(*where)
    total, simulated = db.execute(own.with_only_columns(
        func.count(Event.id), func.count(Event.id).filter(Event.simulated))).one()
    rows = db.scalars(own.order_by(*order).offset((page - 1) * page_size).limit(page_size)
                      .options(selectinload(Event.incident_link), selectinload(Event.evidence)))
    keep = platform_settings(db).retention_days
    return EventPage(items=[to_event(e, keep) for e in rows], total=total, simulated=simulated, page=page,
                     page_size=page_size)


@router.get("/{event_id}", response_model=EventOut)
def get_event(owner: HomeownerUser, db: Db, event_id: str) -> EventOut:
    return to_event(_own_event(db, owner, event_id), platform_settings(db).retention_days)


@router.post("/{event_id}/review", response_model=EventOut)
def review_event(owner: HomeownerUser, db: Db, event_id: str, body: ReviewRequest) -> EventOut:
    """SA-07 / FS-07: the Homeowner decides. A review can be changed later, also when the event is already
    part of an incident: the incident and its history stay."""
    event = _own_event(db, owner, event_id, lock=True)
    false_alarm = body.status == "false_alarm"
    if false_alarm and body.reason not in FALSE_ALARM_REASONS[event.type]:
        raise validation_error({"reason": "Choose a reason."})
    event.review_status = body.status
    event.review_reason = body.reason if false_alarm else None
    event.review_note = body.note or None
    event.reviewed_at = clock.now()
    db.commit()
    return to_event(event, platform_settings(db).retention_days)
