"""Daily cleanup of old evidence (EE-08), and housekeeping of expired tokens.

On Azure a GitHub Actions schedule calls POST /api/v1/maintenance/evidence-cleanup once a day
(.github/workflows/evidence-cleanup.yml). By hand:
    python -m app.cli retention-cleanup
"""

import logging
from datetime import timedelta

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app import clock
from app.config import get_settings
from app.models import CleanupRun, EvidenceFile, MfaChallenge, PasswordLink, StreamToken, UserSession
from app.supabase import SupabaseClient, SupabaseError, SupabaseUnavailable
from app.views import platform_settings

log = logging.getLogger("app.maintenance")


class CleanupFailed(Exception):
    """Storage did not delete the files. Their rows are still there, so the next run tries again."""


def evidence_cleanup(db: Session, supabase: SupabaseClient, batch: int = 100) -> CleanupRun:
    """Deletes evidence files older than the retention setting (UP-06). Their events and incidents stay."""
    started = clock.now()
    cutoff = started - timedelta(days=platform_settings(db).retention_days)
    deleted, ok = 0, True
    while True:
        # Two runs at the same time: each skips the rows that the other one is working on.
        rows = db.execute(select(EvidenceFile.id, EvidenceFile.storage_path)
                          .where(EvidenceFile.captured_at < cutoff)
                          .order_by(EvidenceFile.captured_at).limit(batch).with_for_update(skip_locked=True)).all()
        if not rows:
            break
        try:
            supabase.storage_remove(get_settings().evidence_bucket, [r.storage_path for r in rows])
        except (SupabaseError, SupabaseUnavailable) as exc:
            db.rollback()
            log.error("Evidence cleanup stopped: Storage failed (%s)", type(exc).__name__)
            ok = False
            break
        # Only now the rows. If this step fails, the next run removes the missing files again, which is fine.
        db.execute(delete(EvidenceFile).where(EvidenceFile.id.in_([r.id for r in rows])))
        db.commit()
        deleted += len(rows)
    run = CleanupRun(started_at=started, finished_at=clock.now(), ok=ok, files_deleted=deleted)
    db.add(run)
    db.commit()
    log.info("Evidence cleanup: %s files deleted, ok=%s", deleted, ok)
    if not ok:
        raise CleanupFailed
    return run


def delete_expired_tokens(db: Session) -> int:
    now = clock.now()
    expired = 0
    for stmt in (
        delete(StreamToken).where(StreamToken.expires_at <= now),
        delete(UserSession).where(UserSession.refresh_expires_at <= now),
        delete(MfaChallenge).where(MfaChallenge.expires_at <= now),
        delete(PasswordLink).where(PasswordLink.expires_at <= now - timedelta(days=1)),
    ):
        expired += db.execute(stmt).rowcount  # type: ignore[attr-defined]
    db.commit()
    return expired
