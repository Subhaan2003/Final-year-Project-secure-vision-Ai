"""Counts for the dashboard, the analytics page and its CSV report (DR-02, DR-03).

Everything comes from one query, so the total, the days, the types, the cameras and the review
outcomes always add up to the same number.
"""

import uuid
from collections import defaultdict
from datetime import UTC, date, datetime, time, timedelta
from functools import lru_cache
from zoneinfo import ZoneInfo, available_timezones

from sqlalchemy import DateTime, func, literal, select
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Session

from app import clock
from app.errors import validation_error
from app.models import Camera, Event, EvidenceFile, Profile, Property
from app.schemas import EVENT_TYPES, AnalyticsCamera, AnalyticsDay, AnalyticsOut, AnalyticsReview, RetentionOut
from app.views import platform_settings

SOON = timedelta(days=7)


@lru_cache
def _zone_names() -> frozenset[str]:
    return frozenset(available_timezones())


def parse_time_zone(name: str) -> ZoneInfo:
    """An IANA name such as "Asia/Karachi". Only known names, so the value is never used as a file path."""
    if name not in _zone_names():
        raise validation_error({"time_zone": "Unknown time zone. Use a name like Asia/Karachi."})
    return ZoneInfo(name)


def _start_of(day: date, zone: ZoneInfo) -> datetime:
    return datetime.combine(day, time.min, tzinfo=zone).astimezone(UTC)


def analytics(db: Session, owner: Profile, days: int, zone: ZoneInfo, camera: Camera | None) -> AnalyticsOut:
    """Today and the days before it, as days in the given time zone."""
    today = clock.now().astimezone(zone).date()
    dates = [today - timedelta(days=n) for n in reversed(range(days))]
    starts = [_start_of(d, zone) for d in dates]
    end = _start_of(today + timedelta(days=1), zone)

    where = [Property.owner_id == owner.id, Event.occurred_at >= starts[0], Event.occurred_at < end]
    if camera is not None:
        where.append(Event.camera_id == camera.id)
    rows = (
        select(
            func.width_bucket(Event.occurred_at, literal(starts, ARRAY(DateTime(timezone=True)))).label("day"),
            Event.type, Event.review_status, Event.simulated, Event.camera_id,
            # The name it has now. A removed camera only has the name saved with its events.
            func.coalesce(Camera.name, Event.camera_name).label("camera_name"),
            Property.id.label("property_id"), Property.name.label("property_name"),
        )
        .join(Property, Property.id == Event.property_id)
        .outerjoin(Camera, Camera.id == Event.camera_id)
        .where(*where)
        .subquery()
    )
    groups = db.execute(select(*rows.c, func.count().label("n")).group_by(*rows.c)).all()

    out_days = [AnalyticsDay(date=d.isoformat(), total=0, simulated=0, by_type=dict.fromkeys(EVENT_TYPES, 0))
                for d in dates]
    by_type: dict[str, int] = dict.fromkeys(EVENT_TYPES, 0)
    review = {"confirmed": 0, "false_alarm": 0, "unreviewed": 0}
    cameras: dict[tuple[uuid.UUID, uuid.UUID | None, str], int] = defaultdict(int)
    properties: dict[uuid.UUID, str] = {}
    for g in groups:
        day = out_days[g.day - 1]
        day.total += g.n
        day.by_type[g.type] += g.n
        by_type[g.type] += g.n
        review[g.review_status] += g.n
        if g.simulated:
            day.simulated += g.n
        cameras[(g.property_id, g.camera_id, g.camera_name)] += g.n
        properties[g.property_id] = g.property_name
    by_camera = [
        AnalyticsCamera(camera_id=str(camera_id) if camera_id else None, camera_name=name,
                        property_name=properties[property_id], count=n)
        for (property_id, camera_id, name), n in cameras.items()
    ]
    by_camera.sort(key=lambda c: (-c.count, c.camera_name, c.property_name, c.camera_id or ""))
    return AnalyticsOut(
        time_zone=zone.key, from_=clock.iso(starts[0]) or "", to=clock.iso(end) or "",
        total=sum(d.total for d in out_days), simulated=sum(d.simulated for d in out_days),
        days=out_days, by_type=by_type, by_camera=by_camera, review=AnalyticsReview(**review),
    )


def retention_info(db: Session, owner: Profile) -> RetentionOut:
    """EE-08: the snapshots and clips that belong to this Homeowner's events."""
    days = platform_settings(db).retention_days
    own = (select(Event.evidence_id).join(Property, Property.id == Event.property_id)
           .where(Property.owner_id == owner.id, Event.evidence_id.is_not(None)))
    soon = clock.now() + SOON - timedelta(days=days)
    total, oldest, expiring = db.execute(
        select(func.count(), func.min(EvidenceFile.captured_at),
               func.count().filter(EvidenceFile.captured_at < soon))
        .select_from(EvidenceFile).where(EvidenceFile.id.in_(own))).one()
    return RetentionOut(retention_days=days, total_items=total, oldest_at=clock.iso(oldest), expiring_soon=expiring)
