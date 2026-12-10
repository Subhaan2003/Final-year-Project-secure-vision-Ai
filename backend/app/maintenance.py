"""Retention cleanup job (EE-08 storage base) and housekeeping of expired tokens.

Run it daily, e.g. with Windows Task Scheduler or cron:
    python -m app.cli retention-cleanup
"""

import logging
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app import clock
from app.config import get_settings
from app.models import EvidenceFile, MfaChallenge, PasswordLink, StreamToken, UserSession
from app.supabase import SupabaseClient
from app.views import platform_settings

log = logging.getLogger("app.maintenance")


@dataclass
class CleanupResult:
    retention_days: int
    files_deleted: int
    expired_tokens_deleted: int


def retention_cleanup(db: Session, supabase: SupabaseClient, batch: int = 500) -> CleanupResult:
    """Deletes evidence files AND their rows older than the retention setting (UP-06)."""
    days = platform_settings(db).retention_days
    cutoff = clock.now() - timedelta(days=days)
    deleted = 0
    while True:
        rows = db.scalars(select(EvidenceFile).where(EvidenceFile.captured_at < cutoff)
                          .order_by(EvidenceFile.captured_at).limit(batch)).all()
        if not rows:
            break
        # Files first: if Storage fails, the rows stay and the next run tries again.
        supabase.storage_remove(get_settings().evidence_bucket, [r.storage_path for r in rows])
        db.execute(delete(EvidenceFile).where(EvidenceFile.id.in_([r.id for r in rows])))
        db.commit()
        deleted += len(rows)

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
    log.info("Retention cleanup: %s evidence files older than %s days deleted", deleted, days)
    return CleanupResult(days, deleted, expired)
