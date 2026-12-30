"""Evidence files: snapshots and short clips in the private Storage bucket.

A Homeowner gets short-lived signed URLs to view their own files. The bucket is
private, so files are never reachable without such a URL.
"""

from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select

from app import clock
from app.auth import Db, HomeownerUser
from app.cameras import parse_id
from app.config import get_settings
from app.errors import ApiError, not_found, validation_error
from app.models import Camera, EvidenceFile, Property
from app.schemas import EvidenceUrl, ViewUrlResponse, ViewUrlsResponse
from app.supabase import SupabaseClient, SupabaseError, SupabaseUnavailable, get_supabase

router = APIRouter(prefix="/evidence", tags=["evidence"])
Supa = Annotated[SupabaseClient, Depends(get_supabase)]

VIEW_URL_TTL = timedelta(minutes=5)
MAX_IDS = 100


def _storage_down() -> ApiError:
    return ApiError(503, "SERVER_ERROR", "Storage is not available right now.")


@router.get("/view-urls", response_model=ViewUrlsResponse)
def view_urls(owner: HomeownerUser, db: Db, supabase: Supa,
              ids: Annotated[str, Query(description=f"Up to {MAX_IDS} evidence ids, separated by commas")]
              ) -> ViewUrlsResponse:
    """View URLs for the small pictures in a list, with one call. Ids that are not yours are left out."""
    keys = {k for k in (parse_id(i) for i in ids.split(",")) if k}
    if len(keys) > MAX_IDS:
        raise validation_error({"ids": f"Ask for at most {MAX_IDS} files."})
    files = db.scalars(
        select(EvidenceFile).join(Camera, Camera.id == EvidenceFile.camera_id)
        .join(Property, Property.id == Camera.property_id)
        .where(EvidenceFile.id.in_(keys), Property.owner_id == owner.id)).all()
    seconds = int(VIEW_URL_TTL.total_seconds())
    try:
        urls = supabase.storage_signed_urls(get_settings().evidence_bucket, [f.storage_path for f in files], seconds)
    except (SupabaseError, SupabaseUnavailable) as exc:
        raise _storage_down() from exc
    return ViewUrlsResponse(expires_in=seconds, items=[
        EvidenceUrl(evidence_id=str(f.id), url=urls.get(f.storage_path)) for f in files])


@router.get("/{evidence_id}/view-url", response_model=ViewUrlResponse)
def view_url(owner: HomeownerUser, db: Db, supabase: Supa, evidence_id: str) -> ViewUrlResponse:
    key = parse_id(evidence_id)
    item = db.get(EvidenceFile, key) if key else None
    camera = db.get(Camera, item.camera_id) if item else None
    # Own files only; anything else looks like it does not exist.
    if item is None or camera is None or camera.property.owner_id != owner.id:
        raise not_found()
    seconds = int(VIEW_URL_TTL.total_seconds())
    try:
        url = supabase.storage_signed_url(get_settings().evidence_bucket, item.storage_path, seconds)
    except SupabaseError as exc:
        raise not_found() from exc  # e.g. the upload never happened
    except SupabaseUnavailable as exc:
        raise _storage_down() from exc
    return ViewUrlResponse(url=url, expires_in=seconds, expires_at=clock.iso(clock.now() + VIEW_URL_TTL) or "")
