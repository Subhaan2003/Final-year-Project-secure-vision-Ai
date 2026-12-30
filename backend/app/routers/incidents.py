"""Incidents (IM-01..IM-08): follow-ups of the signed-in Homeowner, started from an event."""

from typing import Annotated

from fastapi import APIRouter, Query
from pydantic import AwareDatetime
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.auth import Db, HomeownerUser
from app.incidents import add_note, change_status, create_incident, escalate, own_incident, to_incident
from app.models import Incident, Property
from app.schemas import (
    CreateIncidentRequest,
    EscalateRequest,
    IncidentList,
    IncidentOut,
    IncidentStatus,
    IncidentStatusRequest,
    NoteRequest,
    Severity,
)

router = APIRouter(prefix="/incidents", tags=["incidents"])


def _save(db: Session, incident: Incident) -> IncidentOut:
    """The answer is read before the commit, while the incident is still locked."""
    out = to_incident(incident)
    db.commit()
    return out


@router.get("", response_model=IncidentList)
def list_incidents(
    owner: HomeownerUser, db: Db,
    status: IncidentStatus | None = None,
    severity: Severity | None = None,
    from_: Annotated[AwareDatetime | None, Query(alias="from", description="Created at or after this time")] = None,
) -> IncidentList:
    where = [Property.owner_id == owner.id]
    if status:
        where.append(Incident.status == status)
    if severity:
        where.append(Incident.severity == severity)
    if from_:
        where.append(Incident.created_at >= from_)
    rows = db.scalars(
        select(Incident).join(Property, Property.id == Incident.property_id).where(*where)
        .order_by(Incident.created_at.desc(), Incident.id.desc())
        .options(selectinload(Incident.links), selectinload(Incident.notes), selectinload(Incident.activity)))
    return IncidentList(items=[to_incident(i) for i in rows])


@router.get("/{incident_id}", response_model=IncidentOut)
def get_incident(owner: HomeownerUser, db: Db, incident_id: str) -> IncidentOut:
    return to_incident(own_incident(db, owner, incident_id))


@router.post("", response_model=IncidentOut, status_code=201,
             responses={409: {"description": "ALREADY_LINKED, FALSE_ALARM"}})
def new_incident(owner: HomeownerUser, db: Db, body: CreateIncidentRequest) -> IncidentOut:
    return _save(db, create_incident(db, owner, body))


@router.post("/{incident_id}/status", response_model=IncidentOut, responses={409: {"description": "NO_CHANGE"}})
def set_status(owner: HomeownerUser, db: Db, incident_id: str, body: IncidentStatusRequest) -> IncidentOut:
    """Open, under review or closed. Reopening a closed incident needs a reason."""
    incident = own_incident(db, owner, incident_id, lock=True)
    change_status(db, incident, owner, body.status, body.reason)
    return _save(db, incident)


@router.post("/{incident_id}/escalate", response_model=IncidentOut,
             responses={409: {"description": "CLOSED, ALREADY_CRITICAL"}})
def escalate_incident(owner: HomeownerUser, db: Db, incident_id: str, body: EscalateRequest) -> IncidentOut:
    """One severity higher, with a reason."""
    incident = own_incident(db, owner, incident_id, lock=True)
    escalate(db, incident, owner, body.reason)
    return _save(db, incident)


@router.post("/{incident_id}/notes", response_model=IncidentOut)
def new_note(owner: HomeownerUser, db: Db, incident_id: str, body: NoteRequest) -> IncidentOut:
    incident = own_incident(db, owner, incident_id, lock=True)
    add_note(db, incident, owner, body.text)
    return _save(db, incident)
