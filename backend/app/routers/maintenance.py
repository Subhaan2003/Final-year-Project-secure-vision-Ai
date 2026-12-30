"""The daily evidence cleanup, started by a GitHub Actions schedule. Not for web, mobile or the machine."""

import hmac
from typing import Annotated

from fastapi import APIRouter, Depends, Request

from app.auth import Db, bearer_token
from app.config import get_settings
from app.errors import ApiError
from app.maintenance import CleanupFailed, evidence_cleanup
from app.schemas import CleanupResponse
from app.supabase import SupabaseClient, get_supabase

router = APIRouter(prefix="/maintenance", tags=["maintenance"])
Supa = Annotated[SupabaseClient, Depends(get_supabase)]


def _check_token(request: Request) -> None:
    expected = get_settings().cleanup_token()
    if expected is None:
        raise ApiError(503, "CLEANUP_OFF", "The cleanup is off: MAINTENANCE_TOKEN is not set, or is too short.")
    # Compared in constant time, so the answer's speed tells nothing about the token.
    if not hmac.compare_digest(bearer_token(request).encode(), expected.encode()):
        raise ApiError(401, "UNAUTHORIZED", "Wrong maintenance token.")


@router.post("/evidence-cleanup", response_model=CleanupResponse, dependencies=[Depends(_check_token)], responses={
    401: {"description": "Wrong MAINTENANCE_TOKEN"},
    503: {"description": "CLEANUP_OFF (no token on the server), or SERVER_ERROR (Storage failed; the files that "
                         "are left are tried again by the next run)"},
})
def run_evidence_cleanup(db: Db, supabase: Supa) -> CleanupResponse:
    """Deletes snapshots and clips older than the retention period, and nothing else."""
    try:
        run = evidence_cleanup(db, supabase)
    except CleanupFailed as exc:
        raise ApiError(503, "SERVER_ERROR", "Storage did not delete the files. The next run tries again.") from exc
    return CleanupResponse(files_deleted=run.files_deleted)
