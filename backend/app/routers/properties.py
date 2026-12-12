"""UP-04: a Homeowner registers and edits their own properties (no delete)."""

from fastapi import APIRouter
from sqlalchemy import select

from app import clock
from app.auth import Db, HomeownerUser
from app.cameras import own_property
from app.errors import not_found
from app.models import Property
from app.schemas import PropertyList, PropertyOut, PropertyPatch, PropertyRequest
from app.views import to_property

router = APIRouter(prefix="/properties", tags=["properties"])


@router.get("", response_model=PropertyList)
def list_properties(owner: HomeownerUser, db: Db) -> PropertyList:
    rows = db.scalars(select(Property).where(Property.owner_id == owner.id)
                      .order_by(Property.created_at, Property.name)).all()
    return PropertyList(items=[to_property(p) for p in rows])


@router.post("", response_model=PropertyOut, status_code=201)
def create_property(owner: HomeownerUser, db: Db, body: PropertyRequest) -> PropertyOut:
    prop = Property(owner_id=owner.id, **body.model_dump())
    db.add(prop)
    db.commit()
    return to_property(prop)


@router.get("/{property_id}", response_model=PropertyOut)
def get_property(owner: HomeownerUser, db: Db, property_id: str) -> PropertyOut:
    prop = own_property(db, owner, property_id)
    if prop is None:
        raise not_found()
    return to_property(prop)


@router.patch("/{property_id}", response_model=PropertyOut)
def update_property(owner: HomeownerUser, db: Db, property_id: str, body: PropertyPatch) -> PropertyOut:
    prop = own_property(db, owner, property_id)
    if prop is None:
        raise not_found()
    for key, value in body.model_dump(exclude_none=True).items():
        setattr(prop, key, value)
    prop.updated_at = clock.now()
    db.commit()
    return to_property(prop)
