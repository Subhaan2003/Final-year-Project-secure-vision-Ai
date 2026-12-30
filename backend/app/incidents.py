"""Rules for incidents (IM-01..IM-08). The same rules and messages as the web's mock API."""

import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import clock
from app.errors import ApiError, not_found, validation_error
from app.events import event_label, own_event
from app.models import Incident, IncidentActivity, IncidentEvent, IncidentNote, Profile, Property
from app.schemas import CreateIncidentRequest, IncidentActivityOut, IncidentNoteOut, IncidentOut

STATUS_LABEL = {"open": "Open", "under_review": "Under review", "closed": "Closed"}
SEVERITY_LABEL = {"low": "Low", "medium": "Medium", "critical": "Critical"}
NEXT_SEVERITY = {"low": "medium", "medium": "critical"}


def incident_label(incident_id: int) -> str:
    return f"INC-{incident_id}"


def own_incident(db: Session, owner: Profile, incident_id: str, *, lock: bool = False) -> Incident:
    """With `lock`, a second change waits here until the first is saved and then sees its result, so no
    step is skipped and no history entry is lost."""
    match = re.fullmatch(r"INC-([1-9][0-9]{0,17})", incident_id)
    if match is None:
        raise not_found()
    query = (select(Incident).join(Property, Property.id == Incident.property_id)
             .where(Incident.id == int(match.group(1)), Property.owner_id == owner.id))
    incident = db.scalar(query.with_for_update(of=Incident) if lock else query)
    if incident is None:
        raise not_found()
    return incident


def _log(db: Session, incident: Incident, by: Profile, kind: str, text: str) -> None:
    incident.updated_at = clock.now()
    db.add(IncidentActivity(incident_id=incident.id, at=incident.updated_at, by_name=by.full_name, kind=kind,
                            text=text))
    db.flush()


def _reason(value: str, why: str) -> str:
    reason = value.strip()
    if len(reason) < 5:
        raise validation_error({"reason": f"Say why you are {why} it (at least 5 characters)."})
    if len(reason) > 200:
        raise validation_error({"reason": "Use 200 characters or fewer."})
    return reason


def create_incident(db: Session, owner: Profile, body: CreateIncidentRequest) -> Incident:
    # Locked: a second request for this event, or a review of it, waits until this one is saved.
    event = own_event(db, owner, body.event_id, lock=True)
    if event is None:
        raise validation_error({"event_id": "Choose one of your events."})
    link = db.get(IncidentEvent, event.id)
    if link is not None:
        raise ApiError(409, "ALREADY_LINKED", f"This event is already part of {incident_label(link.incident_id)}.")
    if event.review_status == "false_alarm":
        raise ApiError(409, "FALSE_ALARM",
                       "This event is marked as a false alarm, so it cannot start an incident.")
    now = clock.now()
    incident = Incident(property_id=event.property_id, title=body.title, severity=body.severity,
                        camera_name=event.camera_name, created_at=now, updated_at=now)
    db.add(incident)
    db.flush()  # gives it its number
    db.add(IncidentEvent(event_id=event.id, incident_id=incident.id))
    _log(db, incident, owner, "created", f"Incident created from {event_label(event)}")
    return incident


def change_status(db: Session, incident: Incident, by: Profile, status: str, reason: str) -> None:
    if status == incident.status:
        raise ApiError(409, "NO_CHANGE", f"The incident is already {STATUS_LABEL[status]}.")
    if incident.status == "closed":  # IM-07: reopening needs a reason
        why = _reason(reason, "reopening")
        incident.status = status
        _log(db, incident, by, "reopened", f"Reopened as {STATUS_LABEL[status]}: {why}")
    else:
        incident.status = status
        _log(db, incident, by, "status", f"Status changed to {STATUS_LABEL[status]}")


def escalate(db: Session, incident: Incident, by: Profile, reason: str) -> None:
    """One step up: Low, Medium, Critical."""
    if incident.status == "closed":
        raise ApiError(409, "CLOSED", "Reopen the incident before escalating it.")
    if incident.severity == "critical":
        raise ApiError(409, "ALREADY_CRITICAL", "This incident is already Critical.")
    why = _reason(reason, "escalating")
    before, incident.severity = incident.severity, NEXT_SEVERITY[incident.severity]
    _log(db, incident, by, "escalated",
         f"Escalated from {SEVERITY_LABEL[before]} to {SEVERITY_LABEL[incident.severity]}: {why}")


def add_note(db: Session, incident: Incident, by: Profile, text: str) -> None:
    db.add(IncidentNote(incident_id=incident.id, at=clock.now(), by_name=by.full_name, text=text))
    _log(db, incident, by, "note", "Added a note")


def to_incident(i: Incident) -> IncidentOut:
    return IncidentOut(
        id=incident_label(i.id), title=i.title, status=i.status, severity=i.severity, camera_name=i.camera_name,
        event_ids=[f"EVT-{link.event_id}" for link in i.links],
        notes=[IncidentNoteOut(id=str(n.id), text=n.text, by=n.by_name, at=clock.iso(n.at) or "") for n in i.notes],
        activity=[IncidentActivityOut(at=clock.iso(a.at) or "", by=a.by_name, kind=a.kind, text=a.text)
                  for a in i.activity],
        created_at=clock.iso(i.created_at) or "", updated_at=clock.iso(i.updated_at) or "",
    )
