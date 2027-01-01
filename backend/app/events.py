"""Rules for security events, shared by the machine route (saving) and the Homeowner routes (reading)."""

import re
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import clock
from app.cameras import face_obscured_on, parse_id
from app.errors import ApiError, validation_error
from app.models import Camera, Event, EvidenceFile, OnPremMachine, Profile, Property, Zone
from app.schemas import (
    ClipMedia,
    EventOut,
    EventReview,
    MachineEventRequest,
    NoMedia,
    SnapshotMedia,
)
from app.views import platform_settings

# The machine's clock may be a little ahead of ours.
MAX_AHEAD = timedelta(minutes=5)

# The kind of zone each event type happens in. The other types cover the whole image.
ZONE_KIND_FOR = {"zone_entry": "restricted", "line_crossing": "line", "loitering": "loitering"}

# Same lists as FALSE_ALARM_REASONS in web/src/lib/api/preview-types.ts.
FALSE_ALARM_REASONS = {
    "person": ("Shadow or reflection", "Animal", "Family member or guest", "Other"),
    "zone_entry": ("Family member or guest", "Delivery or service visit", "Animal", "Other"),
    "line_crossing": ("Family member or guest", "Delivery or service visit", "Animal", "Other"),
    "loitering": ("Family member or guest", "Waiting delivery driver", "Neighbour", "Other"),
    "face_obscured": ("Helmet, cap or scarf for weather", "Wearing a mask for health", "Poor lighting", "Other"),
    "fire_smoke": ("Cooking or barbecue", "Steam or fog", "Sunlight or headlights", "Other"),
}


def camera_not_found() -> ApiError:
    """Its own code, so the machine can tell a removed camera from a wrong server address (NOT_FOUND)."""
    return ApiError(404, "CAMERA_NOT_FOUND", "This property has no such camera.")


def privacy_mode_on() -> ApiError:
    return ApiError(409, "PRIVACY_MODE", "Privacy mode is on for this camera, so nothing is saved.")


def _zone_not_found() -> ApiError:
    return ApiError(422, "ZONE_NOT_FOUND", "This camera has no such zone.")


def _evidence_not_found() -> ApiError:
    return ApiError(422, "EVIDENCE_NOT_FOUND", "This camera has no such evidence file.")


def _check_feature(camera: Camera, event_type: str) -> None:
    ai = camera.ai
    on = {
        "person": ai.person_tracking,
        "zone_entry": ai.unauthorized_entry,
        "line_crossing": ai.unauthorized_entry,
        "loitering": ai.suspicious_activity,
        "face_obscured": face_obscured_on(ai),
        "fire_smoke": ai.fire_smoke,
    }[event_type]
    if not on:
        raise ApiError(409, "FEATURE_OFF", "This AI feature is off for this camera.")


def _check_time(db: Session, body: MachineEventRequest) -> None:
    now = clock.now()
    if body.occurred_at > now + MAX_AHEAD:
        raise ApiError(422, "EVENT_IN_FUTURE", "The event time is more than 5 minutes in the future.")
    days = platform_settings(db).retention_days
    if body.occurred_at < now - timedelta(days=days):
        raise ApiError(422, "EVENT_TOO_OLD", f"The event is older than the retention period ({days} days).")


def _zone_for(db: Session, camera: Camera, body: MachineEventRequest) -> Zone | None:
    kind = ZONE_KIND_FOR.get(body.type)
    if body.zone_id is None:
        if kind is not None:
            raise validation_error({"zone_id": "This event type needs a zone."})
        return None
    key = parse_id(body.zone_id)
    zone = db.get(Zone, key) if key else None
    if zone is None or zone.camera_id != camera.id:
        raise _zone_not_found()
    if zone.kind != kind:
        raise ApiError(422, "ZONE_MISMATCH", "This kind of zone does not belong to this event type.")
    return zone


def _evidence_for(db: Session, camera: Camera, body: MachineEventRequest) -> EvidenceFile | None:
    item = None
    if body.evidence_id is not None:
        key = parse_id(body.evidence_id)
        item = db.get(EvidenceFile, key) if key else None
        if item is None or item.camera_id != camera.id:
            raise _evidence_not_found()
    is_clip = item is not None and item.kind == "clip"
    if is_clip != (body.clip_seconds is not None):
        raise validation_error({"clip_seconds": "Send the length for a clip, and only for a clip."})
    return item


def _saved_before(db: Session, machine: OnPremMachine, body: MachineEventRequest) -> Event | None:
    return db.scalar(select(Event).where(Event.property_id == machine.property_id,
                                         Event.machine_event_id == body.event_id))


def save_event(db: Session, machine: OnPremMachine, body: MachineEventRequest) -> tuple[Event, bool]:
    """Checks and adds the event. Returns it, and whether an earlier request had already saved it."""
    # First, so a retry gets the same answer even if privacy mode was turned on in between.
    saved = _saved_before(db, machine, body)
    if saved is not None:
        return saved, True
    key = parse_id(body.camera_id)
    camera = db.get(Camera, key) if key else None
    if camera is None or camera.property_id != machine.property_id:
        raise camera_not_found()
    if camera.privacy_mode:
        raise privacy_mode_on()
    _check_feature(camera, body.type)
    _check_time(db, body)
    if (body.type == "loitering") != (body.loitering_seconds is not None):
        raise validation_error({"loitering_seconds": "Send it for loitering, and only for loitering."})
    zone = _zone_for(db, camera, body)
    evidence = _evidence_for(db, camera, body)
    event = Event(
        property_id=machine.property_id, machine_event_id=body.event_id, type=body.type,
        camera_id=camera.id, camera_name=camera.name,
        zone_id=zone.id if zone else None, zone_name=zone.name if zone else None,
        occurred_at=body.occurred_at, received_at=clock.now(), confidence=body.confidence,
        loitering_seconds=body.loitering_seconds,
        evidence_id=evidence.id if evidence else None, evidence_kind=evidence.kind if evidence else None,
        clip_seconds=body.clip_seconds, simulated=body.simulated,
    )
    try:
        with db.begin_nested():
            db.add(event)
            if evidence is not None and body.occurred_at < evidence.captured_at:
                # Uploaded late (e.g. after an internet failure): the retention period counts from the real time.
                evidence.captured_at = body.occurred_at
    except IntegrityError as exc:
        # Something changed between the checks above and saving.
        constraint = getattr(getattr(exc.orig, "diag", None), "constraint_name", None)
        if constraint == "uq_events_machine_event":  # another request saved the same event just now
            saved = _saved_before(db, machine, body)
            if saved is not None:
                return saved, True
        gone = {"events_camera_id_fkey": camera_not_found, "events_zone_id_fkey": _zone_not_found,
                "events_evidence_id_fkey": _evidence_not_found}.get(str(constraint))
        if gone is not None:  # deleted just now
            raise gone() from exc
        raise
    return event, False


def event_label(event: Event) -> str:
    return f"EVT-{event.id}"


def own_event(db: Session, owner: Profile, event_id: str, *, lock: bool = False) -> Event | None:
    """An event of this Homeowner by its label. With `lock`, other changes to it wait until the commit."""
    match = re.fullmatch(r"EVT-([1-9][0-9]{0,17})", event_id)
    if match is None:
        return None
    query = (select(Event).join(Property, Property.id == Event.property_id)
             .where(Event.id == int(match.group(1)), Property.owner_id == owner.id))
    return db.scalar(query.with_for_update(of=Event) if lock else query)


def to_event(e: Event, retention_days: int) -> EventOut:
    # The row, not only its id: the daily cleanup may have deleted it a moment ago.
    file = str(e.evidence.id) if e.evidence else None
    media: NoMedia | SnapshotMedia | ClipMedia
    if e.evidence_kind == "clip":
        media = ClipMedia(seconds=e.clip_seconds or 0, evidence_id=file)
    elif e.evidence_kind == "snapshot":
        media = SnapshotMedia(evidence_id=file)
    else:
        media = NoMedia()
    return EventOut(
        id=event_label(e), type=e.type, camera_id=str(e.camera_id) if e.camera_id else None,
        camera_name=e.camera_name, property_name=e.property.name,
        zone_id=str(e.zone_id) if e.zone_id else None, zone_name=e.zone_name,
        occurred_at=clock.iso(e.occurred_at) or "", confidence=e.confidence, loitering_seconds=e.loitering_seconds,
        media=media,
        evidence_delete_at=clock.iso(e.evidence.captured_at + timedelta(days=retention_days)) if e.evidence else None,
        review=EventReview(status=e.review_status, reason=e.review_reason, note=e.review_note,
                           reviewed_at=clock.iso(e.reviewed_at)),
        incident_id=f"INC-{e.incident_link.incident_id}" if e.incident_link else None,
        simulated=e.simulated,
    )
