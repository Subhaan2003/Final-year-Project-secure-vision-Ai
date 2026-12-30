"""Dashboard, analytics and evidence retention (DR-01..03, EE-08) of the signed-in Homeowner."""

from typing import Annotated, Literal

from fastapi import APIRouter, Query

from app.analytics import analytics, parse_time_zone, retention_info
from app.auth import Db, HomeownerUser
from app.cameras import own_camera
from app.schemas import AnalyticsOut, RetentionOut

router = APIRouter(tags=["analytics"])


@router.get("/analytics", response_model=AnalyticsOut)
def get_analytics(
    owner: HomeownerUser, db: Db,
    time_zone: Annotated[str, Query(max_length=64, description="IANA name, e.g. Asia/Karachi. Days are days there.")],
    days: Literal["7", "30"] = "7",
    camera_id: str | None = None,
) -> AnalyticsOut:
    """Events per day, type, camera and review outcome. Days without events are 0. Events of removed
    cameras count, and simulated ones too: `simulated` says how many."""
    zone = parse_time_zone(time_zone)
    camera = own_camera(db, owner, camera_id) if camera_id else None
    return analytics(db, owner, int(days), zone, camera)


@router.get("/evidence-retention", response_model=RetentionOut)
def get_retention(owner: HomeownerUser, db: Db) -> RetentionOut:
    return retention_info(db, owner)
