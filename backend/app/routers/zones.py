"""Zones and boundary lines on a camera (UE-01, UE-02, UE-06..08, SA-01, PD-05), for the signed-in Homeowner."""

from fastapi import APIRouter, Response
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import clock
from app.auth import Db, HomeownerUser
from app.cameras import own_camera, parse_id, to_zone
from app.errors import not_found, validation_error
from app.models import Camera, Profile, Property, Zone
from app.schemas import CreateZoneRequest, ZoneFields, ZoneList, ZoneOut

router = APIRouter(prefix="/zones", tags=["zones"])

NAME_TAKEN = {"name": "This camera already has a zone with this name."}


def _own_zone(db: Session, owner: Profile, zone_id: str) -> Zone:
    key = parse_id(zone_id)
    zone = db.scalar(
        select(Zone).join(Camera, Camera.id == Zone.camera_id).join(Property, Property.id == Camera.property_id)
        .where(Zone.id == key, Property.owner_id == owner.id)
    ) if key else None
    if zone is None:
        raise not_found()
    return zone


def _apply(db: Session, zone: Zone, body: ZoneFields) -> None:
    """Checks the shape and the name, then fills in the zone."""
    errors: dict[str, str] = {}
    is_line = body.kind == "line"
    if is_line and len(body.points) != 2:
        errors["points"] = "A boundary line needs exactly 2 points."
    elif not is_line and not 3 <= len(body.points) <= 20:
        errors["points"] = "An area needs 3 to 20 points."
    if is_line and body.direction not in ("in", "out", "both"):
        errors["direction"] = "Choose a direction."
    with db.no_autoflush:
        same_name = select(Zone.id).where(Zone.camera_id == zone.camera_id,
                                          func.lower(Zone.name) == func.lower(body.name))
        if zone.id is not None:
            same_name = same_name.where(Zone.id != zone.id)
        if db.scalar(same_name.limit(1)) is not None:
            errors.update(NAME_TAKEN)
    if errors:
        raise validation_error(errors)
    zone.name, zone.kind = body.name, body.kind
    zone.points = [list(p) for p in body.points]
    zone.direction = body.direction if is_line else None  # only lines have a direction
    zone.updated_at = clock.now()


def _commit(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        constraint = getattr(getattr(exc.orig, "diag", None), "constraint_name", None)
        if constraint == "uq_zones_camera_name":  # the same name was saved by another request just now
            raise validation_error(NAME_TAKEN) from exc
        if constraint == "zones_camera_id_fkey":  # the camera was deleted just now
            raise not_found() from exc
        raise


@router.get("", response_model=ZoneList)
def list_zones(owner: HomeownerUser, db: Db, camera_id: str | None = None) -> ZoneList:
    query = (select(Zone).join(Camera, Camera.id == Zone.camera_id)
             .join(Property, Property.id == Camera.property_id).where(Property.owner_id == owner.id))
    if camera_id:
        query = query.where(Zone.camera_id == own_camera(db, owner, camera_id).id)
    return ZoneList(items=[to_zone(z) for z in db.scalars(query.order_by(Zone.created_at, Zone.id))])


@router.post("", response_model=ZoneOut, status_code=201)
def create_zone(owner: HomeownerUser, db: Db, body: CreateZoneRequest) -> ZoneOut:
    zone = Zone(camera_id=own_camera(db, owner, body.camera_id).id)
    _apply(db, zone, body)
    db.add(zone)
    _commit(db)
    return to_zone(zone)


@router.put("/{zone_id}", response_model=ZoneOut)
def update_zone(owner: HomeownerUser, db: Db, zone_id: str, body: ZoneFields) -> ZoneOut:
    zone = _own_zone(db, owner, zone_id)
    _apply(db, zone, body)
    _commit(db)
    return to_zone(zone)


@router.delete("/{zone_id}", status_code=204)
def delete_zone(owner: HomeownerUser, db: Db, zone_id: str) -> Response:
    db.delete(_own_zone(db, owner, zone_id))
    db.commit()
    return Response(status_code=204)
