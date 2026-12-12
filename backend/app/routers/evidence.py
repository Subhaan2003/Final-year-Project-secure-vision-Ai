"""Evidence files (storage base only; the full events feature is Sprint 5).

A Homeowner gets a short-lived signed URL to VIEW one of their own snapshots.
The bucket is private, so files are never reachable without such a URL.
"""

from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends

from app import clock
from app.auth import Db, HomeownerUser
from app.cameras import parse_id
from app.config import get_settings
from app.errors import ApiError, not_found
from app.models import Camera, EvidenceFile
from app.schemas import ViewUrlResponse
from app.supabase import SupabaseClient, SupabaseError, SupabaseUnavailable, get_supabase

router = APIRouter(prefix="/evidence", tags=["evidence"])
Supa = Annotated[SupabaseClient, Depends(get_supabase)]

VIEW_URL_TTL = timedelta(minutes=5)


@router.get("/{evidence_id}/view-url", response_model=ViewUrlResponse)
def view_url(owner: HomeownerUser, db: Db, supabase: Supa, evidence_id: str) -> ViewUrlResponse:
    key = parse_id(evidence_id)
    item = db.get(EvidenceFile, key) if key else None
    camera = db.get(Camera, item.camera_id) if item else None
    # Own snapshots only; anything else looks like it does not exist.
    if item is None or camera is None or camera.property.owner_id != owner.id or item.kind != "snapshot":
        raise not_found()
    seconds = int(VIEW_URL_TTL.total_seconds())
    try:
        url = supabase.storage_signed_url(get_settings().evidence_bucket, item.storage_path, seconds)
    except SupabaseError as exc:
        raise not_found() from exc  # e.g. the upload never happened
    except SupabaseUnavailable as exc:
        raise ApiError(503, "SERVER_ERROR", "Storage is not available right now.") from exc
    return ViewUrlResponse(url=url, expires_in=seconds, expires_at=clock.iso(clock.now() + VIEW_URL_TTL) or "")
