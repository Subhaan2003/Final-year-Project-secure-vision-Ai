"""Camera rules shared by the Homeowner routes and the on-premises machine routes."""

import uuid
from datetime import timedelta
from typing import Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import clock
from app.config import get_settings
from app.crypto import decrypt_camera_secret, encrypt_camera_secret, hash_token
from app.errors import ApiError, not_found
from app.models import (
    AiSettings,
    Camera,
    CameraCredentials,
    CameraJob,
    OnPremMachine,
    Profile,
    Property,
    StreamToken,
    UserSession,
    Zone,
)
from app.schemas import (
    AiFeatures,
    AiSettingsOut,
    CameraOut,
    CameraTestResult,
    ConnectionChange,
    Pipeline,
    StreamAccess,
    ZoneOut,
    normalize_rtsp_url,
)

# Without a report for this long, the last known status is no longer true.
STATUS_VALID_FOR = timedelta(minutes=2)

# What the on-premises machine found, in words the Homeowner understands.
TEST_MESSAGES = {
    "ok": "The on-premises machine connected to the camera stream.",
    "no_response": "The camera did not respond to the on-premises machine (connection timed out).",
    "auth_failed": "The camera rejected the username or password.",
}
PRIVACY_TEST_MESSAGE = "Privacy mode is on, so the camera was not contacted. Turn privacy mode off and try again."
NO_MACHINE_MESSAGE = (
    "The on-premises machine did not answer. Check that it is switched on and connected to the internet."
)


def parse_id(value: str) -> uuid.UUID | None:
    try:
        return uuid.UUID(value)
    except (ValueError, TypeError):
        return None


def own_property(db: Session, owner: Profile, property_id: str | None) -> Property | None:
    """A Homeowner only ever sees their own properties; anything else is 'not found'."""
    key = parse_id(property_id or "")
    if key is None:
        return None
    prop = db.get(Property, key)
    return prop if prop is not None and prop.owner_id == owner.id else None


def own_camera(db: Session, owner: Profile, camera_id: str) -> Camera:
    key = parse_id(camera_id)
    camera = db.get(Camera, key) if key else None
    if camera is None or camera.property.owner_id != owner.id:
        raise not_found()
    return camera


def own_zone(db: Session, owner: Profile, zone_id: str) -> Zone:
    key = parse_id(zone_id)
    zone = db.scalar(
        select(Zone).join(Camera, Camera.id == Zone.camera_id).join(Property, Property.id == Camera.property_id)
        .where(Zone.id == key, Property.owner_id == owner.id)
    ) if key else None
    if zone is None:
        raise not_found()
    return zone


def set_credentials(camera: Camera, rtsp_url: str, username: str, password: str) -> None:
    values = {
        "rtsp_url_enc": encrypt_camera_secret(rtsp_url),
        "username_enc": encrypt_camera_secret(username),
        "password_enc": encrypt_camera_secret(password),
        "updated_at": clock.now(),
    }
    if camera.credentials is None:
        camera.credentials = CameraCredentials(**values)
    else:
        for key, value in values.items():
            setattr(camera.credentials, key, value)


def credentials_of(camera: Camera) -> tuple[str, str, str]:
    c = camera.credentials
    if c is None:
        raise ApiError(409, "CONFLICT", "This camera has no connection details.")
    return (decrypt_camera_secret(c.rtsp_url_enc), decrypt_camera_secret(c.username_enc),
            decrypt_camera_secret(c.password_enc))


def check_duplicate(db: Session, property_id: uuid.UUID, rtsp_url: str, except_camera: uuid.UUID | None = None) -> None:
    """CM-08: the same stream may not be added twice at one property (homes reuse private IPs).
    Addresses are encrypted, so each one at this property is decrypted and compared."""
    wanted = normalize_rtsp_url(rtsp_url)
    cameras = db.scalars(select(Camera).where(Camera.property_id == property_id)).unique().all()
    for other in cameras:
        if other.id == except_camera or other.credentials is None:
            continue
        if normalize_rtsp_url(decrypt_camera_secret(other.credentials.rtsp_url_enc)) == wanted:
            prop = db.get(Property, property_id)
            # Names the existing camera, never echoes the address back.
            message = (f"This stream is already added as “{other.name}” at "
                       f"{prop.name if prop else 'this property'}. Nothing was saved.")
            raise ApiError(409, "DUPLICATE_STREAM", message, {"fields": {"rtsp_url": message}})


def _latest_job(db: Session, camera: Camera, kind: str) -> CameraJob | None:
    return db.scalar(
        select(CameraJob).where(CameraJob.camera_id == camera.id, CameraJob.kind == kind)
        .order_by(CameraJob.requested_at.desc()).limit(1)
    )


def expire_stale_jobs(db: Session, camera: Camera) -> None:
    """A job the machine never answered fails after the timeout (so the Homeowner can retry)."""
    limit = clock.now() - timedelta(seconds=get_settings().machine_job_timeout_seconds)
    stale = db.scalars(select(CameraJob).where(
        CameraJob.camera_id == camera.id, CameraJob.status == "pending", CameraJob.requested_at < limit
    )).all()
    for job in stale:
        finish_job(job, "failed", NO_MACHINE_MESSAGE)
    if stale:
        db.commit()


def pending_job(db: Session, camera: Camera, kind: str) -> CameraJob | None:
    expire_stale_jobs(db, camera)
    job = _latest_job(db, camera, kind)
    return job if job is not None and job.status == "pending" else None


def finish_job(job: CameraJob, status: str, message: str) -> None:
    job.status = status
    job.message = message
    job.completed_at = clock.now()
    # Never keep untested or rejected secrets around.
    job.candidate_rtsp_url_enc = job.candidate_username_enc = job.candidate_password_enc = None


def result_message(health: str, unsupported_codec: str | None) -> str:
    if health == "no_response" and unsupported_codec:
        return (f"The camera answered, but it sends {unsupported_codec} video. Change the video format to H.264 "
                "in the camera's own settings and try again.")
    return TEST_MESSAGES[health]


def apply_health(camera: Camera, health: str, unsupported_codec: str | None = None) -> None:
    """CM-04 / CM-10: status, last-seen time and a simple error reason."""
    now = clock.now()
    camera.last_report_at = now
    camera.unsupported_codec = unsupported_codec if health == "no_response" else None
    if camera.unsupported_codec:
        camera.status, camera.error_reason = "error", None
    elif health == "ok":
        camera.status, camera.error_reason, camera.last_seen_at = "online", None, now
    elif health == "no_response":
        camera.status, camera.error_reason = "offline", "no_response"
    else:
        camera.status, camera.error_reason = "error", "wrong_password"


def current_status(camera: Camera) -> tuple[str, str | None]:
    """Status and reason to show now. The stored ones are what the machine said last; after two
    minutes without a report the camera counts as offline."""
    if camera.last_report_at is None or (camera.status == "offline" and camera.error_reason is None):
        return "offline", "waiting_for_machine"  # nobody has checked this camera yet
    if clock.now() - camera.last_report_at > STATUS_VALID_FOR:
        return "offline", "machine_offline"
    return camera.status, camera.error_reason


def viewing_machine(db: Session, property_id: uuid.UUID) -> tuple[
        OnPremMachine | None, Literal["machine_offline", "no_video_address"] | None]:
    """The machine that sends this property's live video: the one that reported last, of those that said
    where their video is. Or None and why there is no video."""
    machines = db.scalars(select(OnPremMachine).where(
        OnPremMachine.property_id == property_id, OnPremMachine.last_seen_at > clock.now() - STATUS_VALID_FOR
    ).order_by(OnPremMachine.last_seen_at.desc(), OnPremMachine.id)).all()
    machine = next((m for m in machines if m.viewing_url), None)
    return machine, None if machine else "no_video_address" if machines else "machine_offline"


def stream_access(db: Session, token: str, camera: Camera | None) -> StreamAccess:
    """LM-04: a token opens only its own camera, for 5 minutes, and only while its viewer is signed in,
    active and still the owner, and privacy mode is off."""
    grant = db.get(StreamToken, hash_token(token))
    now = clock.now()
    if camera is None or grant is None or grant.camera_id != camera.id or grant.expires_at <= now:
        return StreamAccess(allowed=False, reason="invalid")
    session = db.get(UserSession, grant.session_id) if grant.session_id else None
    viewer = db.get(Profile, grant.user_id)
    if (session is None or session.refresh_expires_at <= now or viewer is None or viewer.status != "active"
            or camera.property.owner_id != viewer.id):
        return StreamAccess(allowed=False, reason="invalid")
    if camera.privacy_mode:
        return StreamAccess(allowed=False, reason="privacy")
    return StreamAccess(allowed=True, expires_in=int((grant.expires_at - now).total_seconds()),
                        viewer=str(session.id))


def note_report(camera: Camera) -> None:
    """The machine reported about this camera, but not how the camera itself is doing (e.g. new
    connection details failed). An outdated status must not become valid again because of that."""
    _, reason = current_status(camera)
    if reason in ("machine_offline", "waiting_for_machine"):
        camera.status, camera.error_reason = "offline", None
    camera.last_report_at = clock.now()


def ai_features(ai: AiSettings) -> AiFeatures:
    return AiFeatures(person_tracking=ai.person_tracking, unauthorized_entry=ai.unauthorized_entry,
                      suspicious_activity=ai.suspicious_activity, fire_smoke=ai.fire_smoke)


def face_obscured_on(ai: AiSettings) -> bool:
    """SA-08 is part of suspicious activity: never on without it."""
    return ai.face_obscured and ai.suspicious_activity


def to_ai_settings(camera: Camera) -> AiSettingsOut:
    # No machine reports AI status yet, so this never claims that AI is running.
    if camera.privacy_mode:
        pipeline = Pipeline(status="stopped", message="Privacy mode is on, so no video is analysed.", since=None)
    elif not any(ai_features(camera.ai).model_dump().values()):
        pipeline = Pipeline(status="stopped", message="All AI features are off for this camera.", since=None)
    else:
        pipeline = Pipeline(status="not_set_up", since=None,
                            message="No machine has reported AI for this camera, so no video is analysed yet.")
    return AiSettingsOut(camera_id=str(camera.id), sensitivity=camera.ai.sensitivity,
                         face_obscured=face_obscured_on(camera.ai), pipeline=pipeline)


def to_zone(zone: Zone) -> ZoneOut:
    return ZoneOut(id=str(zone.id), camera_id=str(zone.camera_id), name=zone.name, kind=zone.kind,
                   points=zone.points, direction=zone.direction,
                   created_at=clock.iso(zone.created_at) or "", updated_at=clock.iso(zone.updated_at) or "")


def to_camera(db: Session, camera: Camera) -> CameraOut:
    expire_stale_jobs(db, camera)
    test = _latest_job(db, camera, "test")
    change = _latest_job(db, camera, "connection_change")
    status_now, reason_now = current_status(camera)
    last_test = None
    if test is not None:
        last_test = CameraTestResult(
            status=test.status,
            message=test.message or "Waiting for the on-premises machine to test the camera…",
            requested_at=clock.iso(test.requested_at) or "",
            completed_at=clock.iso(test.completed_at),
        )
    connection_change = None
    if change is not None:
        status = {"pending": "pending", "success": "applied", "failed": "rejected"}[change.status]
        message = {
            "pending": "The on-premises machine is testing the new connection details…",
            "applied": "The new connection details passed the test and are now in use.",
            "rejected": f"The new details failed the test: {change.message} Your current connection details were kept.",
        }[status]
        connection_change = ConnectionChange(
            status=status,
            message=message,
            requested_at=clock.iso(change.requested_at) or "",
            completed_at=clock.iso(change.completed_at),
        )
    return CameraOut(
        id=str(camera.id),
        property_id=str(camera.property_id),
        property_name=camera.property.name,
        name=camera.name,
        location_label=camera.location_label,
        has_credentials=camera.credentials is not None,
        status=status_now,
        last_seen_at=clock.iso(camera.last_seen_at),
        error_reason=reason_now,
        unsupported_codec=camera.unsupported_codec if status_now == "error" else None,
        last_test=last_test,
        ai_features=ai_features(camera.ai),
        privacy_mode=camera.privacy_mode,
        ai_active=False,  # until a machine reports that its AI is running
        connection_change=connection_change,
        created_at=clock.iso(camera.created_at) or "",
        updated_at=clock.iso(camera.updated_at) or "",
    )
