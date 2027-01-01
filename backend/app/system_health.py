"""System health for Administrators (DR-04). Only measured values; None means "never reported"."""

import time
from datetime import timedelta

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app import clock
from app.cameras import STATUS_VALID_FOR, current_status
from app.config import API_VERSION, get_settings
from app.models import Camera, CleanupRun, OnPremMachine, Profile, Property
from app.schemas import CleanupHealth, DatabaseHealth, HealthState, MachineHealth, SystemHealthOut

SLOW_DATABASE_MS = 1000
# The cleanup runs once a day; GitHub can start it some hours late.
CLEANUP_LATE_AFTER = timedelta(hours=36)


def _database(db: Session) -> DatabaseHealth:
    db.execute(text("SELECT 1"))  # opens the connection, so only the answer is measured below
    started = time.perf_counter()
    db.execute(text("SELECT 1"))
    ms = round((time.perf_counter() - started) * 1000, 1)
    used, limit = db.execute(text("SELECT (SELECT coalesce(sum(numbackends), 0) FROM pg_stat_database)::int, "
                                  "current_setting('max_connections')::int")).one()
    busy = ms > SLOW_DATABASE_MS or used >= limit * 0.9
    return DatabaseHealth(state="degraded" if busy else "healthy", response_ms=ms, connections=used,
                          max_connections=limit)


def _machine(m: OnPremMachine, home: Property, owner_name: str, cameras: list[Camera]) -> MachineHealth:
    online = sum(current_status(c)[0] == "online" for c in cameras)
    state: HealthState = "healthy"
    message = None
    if m.last_seen_at is None:
        state, message = "unknown", "This machine has never contacted the server."
    elif clock.now() - m.last_seen_at > STATUS_VALID_FOR:
        state, message = "down", "No contact for more than 2 minutes. The machine may be off or offline."
    elif online < len(cameras):
        count = len(cameras) - online
        state, message = "degraded", f"{count} {'camera is' if count == 1 else 'cameras are'} not online."
    return MachineHealth(
        id=str(m.id), name=m.name, owner_name=owner_name, property_name=f"{home.name}, {home.city}", state=state,
        last_contact_at=clock.iso(m.last_seen_at), cameras_total=len(cameras), cameras_online=online,
        software_version=m.software_version, message=message)


def _cleanup(db: Session) -> CleanupHealth:
    enabled = get_settings().cleanup_token() is not None
    last = db.scalar(select(CleanupRun).order_by(CleanupRun.finished_at.desc(), CleanupRun.id.desc()).limit(1))
    success = db.scalar(select(func.max(CleanupRun.finished_at)).where(CleanupRun.ok))
    state: HealthState = "healthy"
    message = None
    if not enabled:
        state, message = "down", "Off: MAINTENANCE_TOKEN is not set on the server."
    elif last is None:
        state, message = "unknown", "It has never run."
    elif not last.ok:
        state, message = "degraded", "The last run failed: Storage did not delete the files. The next run tries again."
    elif clock.now() - last.finished_at > CLEANUP_LATE_AFTER:
        state, message = "degraded", "It has not run for more than 36 hours. Check the workflow in GitHub Actions."
    return CleanupHealth(state=state, enabled=enabled, last_run_at=clock.iso(last.finished_at) if last else None,
                         last_success_at=clock.iso(success), files_deleted=last.files_deleted if last else None,
                         message=message)


def system_health(db: Session) -> SystemHealthOut:
    cameras: dict[object, list[Camera]] = {}
    for c in db.scalars(select(Camera)).unique():
        cameras.setdefault(c.property_id, []).append(c)
    machines = db.execute(
        select(OnPremMachine, Property, Profile.full_name)
        .join(Property, Property.id == OnPremMachine.property_id)
        .join(Profile, Profile.id == Property.owner_id)
        .order_by(Profile.full_name, Property.name, OnPremMachine.name, OnPremMachine.id)).all()
    return SystemHealthOut(
        checked_at=clock.iso(clock.now()) or "", api_version=API_VERSION, database=_database(db),
        cleanup=_cleanup(db),
        machines=[_machine(m, home, name, cameras.get(home.id, [])) for m, home, name in machines])
