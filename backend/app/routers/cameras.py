"""CM-01..CM-10 cameras and LM-01/LM-04 live-view tokens, for the signed-in Homeowner.

Credentials are write-only: accepted here, stored encrypted, never returned.
"""

from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import delete, select

from app import clock
from app.audit import add_audit
from app.auth import Db, HomeownerUser
from app.cameras import (
    check_duplicate,
    credentials_of,
    current_status,
    own_camera,
    own_property,
    parse_id,
    pending_job,
    set_credentials,
    to_ai_settings,
    to_camera,
)
from app.config import get_settings
from app.crypto import encrypt_camera_secret, hash_token, new_token
from app.errors import ApiError, validation_error
from app.models import AiSettings, Camera, CameraJob, EvidenceFile, Profile, Property, StreamToken
from app.schemas import (
    AiFeatures,
    AiSettingsOut,
    AiSettingsRequest,
    CameraList,
    CameraOut,
    ConnectionChangeRequest,
    CreateCameraRequest,
    GatewayState,
    PrivacyRequest,
    StreamSession,
    UpdateCameraRequest,
)
from app.supabase import SupabaseClient, SupabaseError, SupabaseUnavailable, get_supabase

router = APIRouter(tags=["cameras"])
Supa = Annotated[SupabaseClient, Depends(get_supabase)]

STREAM_TOKEN_TTL = timedelta(minutes=5)
CHOOSE_PROPERTY = {"property_id": "Choose one of your properties."}


@router.get("/cameras", response_model=CameraList)
def list_cameras(owner: HomeownerUser, db: Db, property_id: str | None = None) -> CameraList:
    owned = select(Property.id).where(Property.owner_id == owner.id)
    query = select(Camera).where(Camera.property_id.in_(owned))
    if property_id:
        key = parse_id(property_id)
        if key is None:
            return CameraList(items=[])
        query = query.where(Camera.property_id == key)
    rows = db.scalars(query.order_by(Camera.created_at, Camera.name)).unique().all()
    return CameraList(items=[to_camera(db, c) for c in rows])


@router.post("/cameras", response_model=CameraOut, status_code=201)
def create_camera(owner: HomeownerUser, db: Db, body: CreateCameraRequest) -> CameraOut:
    prop = own_property(db, owner, body.property_id)
    if prop is None:
        raise validation_error(CHOOSE_PROPERTY)
    check_duplicate(db, prop.id, body.rtsp_url)
    camera = Camera(property=prop, name=body.name, location_label=body.location_label or None)
    # CM-05: new cameras start with all four AI features on.
    camera.ai = AiSettings(person_tracking=True, unauthorized_entry=True, suspicious_activity=True, fire_smoke=True)
    set_credentials(camera, body.rtsp_url, body.username, body.password)
    db.add(camera)
    db.commit()
    return to_camera(db, camera)


@router.get("/cameras/{camera_id}", response_model=CameraOut)
def get_camera(owner: HomeownerUser, db: Db, camera_id: str) -> CameraOut:
    return to_camera(db, own_camera(db, owner, camera_id))


@router.patch("/cameras/{camera_id}", response_model=CameraOut)
def update_camera(owner: HomeownerUser, db: Db, camera_id: str, body: UpdateCameraRequest) -> CameraOut:
    camera = own_camera(db, owner, camera_id)
    target = camera.property
    if body.property_id is not None:
        found = own_property(db, owner, body.property_id)
        if found is None:
            raise validation_error(CHOOSE_PROPERTY)
        target = found
    if target.id != camera.property_id and camera.credentials is not None:
        # Moving the camera must not create a duplicate at the new property.
        check_duplicate(db, target.id, credentials_of(camera)[0], except_camera=camera.id)
    if body.name is not None:
        camera.name = body.name
    if body.location_label is not None:
        camera.location_label = body.location_label or None
    camera.property = target
    camera.updated_at = clock.now()
    db.commit()
    return to_camera(db, camera)


@router.delete("/cameras/{camera_id}", status_code=204)
def delete_camera(owner: HomeownerUser, db: Db, supabase: Supa, camera_id: str) -> Response:
    camera = own_camera(db, owner, camera_id)
    paths = list(db.scalars(select(EvidenceFile.storage_path).where(EvidenceFile.camera_id == camera.id)))
    if paths:
        try:
            supabase.storage_remove(get_settings().evidence_bucket, paths)
        except (SupabaseError, SupabaseUnavailable) as exc:
            raise ApiError(503, "SERVER_ERROR", "The camera's evidence files could not be removed. Try again.") from exc
    db.delete(camera)
    db.commit()
    return Response(status_code=204)


@router.post("/cameras/{camera_id}/test", response_model=CameraOut, status_code=202)
def test_camera(owner: HomeownerUser, db: Db, camera_id: str) -> CameraOut:
    """CM-03: queued for the on-premises machine, which reports back. Poll GET for the result."""
    camera = own_camera(db, owner, camera_id)
    if pending_job(db, camera, "test"):
        raise ApiError(409, "CONFLICT", "A connection test is already running for this camera.")
    db.add(CameraJob(camera_id=camera.id, kind="test"))
    db.commit()
    return to_camera(db, camera)


@router.post("/cameras/{camera_id}/connection-change", response_model=CameraOut, status_code=202)
def change_connection(owner: HomeownerUser, db: Db, camera_id: str, body: ConnectionChangeRequest) -> CameraOut:
    """CM-06: the new details replace the old ones only if the on-premises test passes."""
    camera = own_camera(db, owner, camera_id)
    if pending_job(db, camera, "connection_change"):
        raise ApiError(409, "CONFLICT", "New connection details are already being tested.")
    check_duplicate(db, camera.property_id, body.rtsp_url, except_camera=camera.id)
    db.add(CameraJob(
        camera_id=camera.id, kind="connection_change",
        candidate_rtsp_url_enc=encrypt_camera_secret(body.rtsp_url),
        candidate_username_enc=encrypt_camera_secret(body.username),
        candidate_password_enc=encrypt_camera_secret(body.password),
    ))
    db.commit()
    return to_camera(db, camera)


@router.put("/cameras/{camera_id}/ai-features", response_model=CameraOut)
def set_ai_features(owner: HomeownerUser, db: Db, camera_id: str, body: AiFeatures) -> CameraOut:
    """CM-05: unauthorized entry and suspicious activity need person tracking (fire/smoke does not)."""
    camera = own_camera(db, owner, camera_id)
    if not body.person_tracking:
        fields = {k: "Turn on person detection and tracking first."
                  for k in ("unauthorized_entry", "suspicious_activity") if getattr(body, k)}
        if fields:
            raise validation_error(fields)
    for key, value in body.model_dump().items():
        setattr(camera.ai, key, value)
    if not body.suspicious_activity:
        camera.ai.face_obscured = False  # part of suspicious activity (SA-08)
    camera.updated_at = clock.now()
    db.commit()
    return to_camera(db, camera)


@router.get("/cameras/{camera_id}/ai-settings", response_model=AiSettingsOut)
def get_ai_settings(owner: HomeownerUser, db: Db, camera_id: str) -> AiSettingsOut:
    """PD-04, PD-06, SA-08: sensitivity, face-obscured indicator and AI status."""
    return to_ai_settings(own_camera(db, owner, camera_id))


@router.put("/cameras/{camera_id}/ai-settings", response_model=AiSettingsOut)
def set_ai_settings(owner: HomeownerUser, db: Db, camera_id: str, body: AiSettingsRequest) -> AiSettingsOut:
    camera = own_camera(db, owner, camera_id)
    if body.face_obscured and not camera.ai.suspicious_activity:
        raise validation_error({"face_obscured": "Turn on suspicious activity for this camera first."})
    camera.ai.sensitivity, camera.ai.face_obscured = body.sensitivity, body.face_obscured
    camera.updated_at = clock.now()
    db.commit()
    return to_ai_settings(camera)


@router.post("/cameras/{camera_id}/privacy", response_model=CameraOut)
def set_privacy(owner: HomeownerUser, db: Db, camera_id: str, body: PrivacyRequest) -> CameraOut:
    """CM-09: privacy mode stops live view and AI processing. Audited."""
    camera = own_camera(db, owner, camera_id)
    if not isinstance(body.enabled, bool):
        raise validation_error({"enabled": "Send true or false."})
    if camera.privacy_mode != body.enabled:
        camera.privacy_mode = body.enabled
        camera.updated_at = clock.now()  # open live views stop at their next gateway check
        add_audit(db, owner, "camera.privacy_on" if body.enabled else "camera.privacy_off", "camera",
                  str(camera.id), f"{camera.name} ({camera.property.name})")
        db.commit()
    return to_camera(db, camera)


# ---------------------------------------------------------------------------
# Live view (LM-01, LM-04). Video is a TEST PATTERN until MediaMTX is set up.
# ---------------------------------------------------------------------------


@router.post("/cameras/{camera_id}/stream-session", response_model=StreamSession)
def stream_session(owner: HomeownerUser, db: Db, request: Request, camera_id: str) -> StreamSession:
    camera = own_camera(db, owner, camera_id)
    if camera.privacy_mode:
        raise ApiError(409, "PRIVACY_MODE", "Privacy mode is on for this camera, so live view is off.")
    now = clock.now()
    db.execute(delete(StreamToken).where(StreamToken.expires_at <= now))
    token = new_token()
    expires_at = now + STREAM_TOKEN_TTL
    db.add(StreamToken(token_hash=hash_token(token), camera_id=camera.id, user_id=owner.id, expires_at=expires_at))
    db.commit()
    # A path, not a full URL: the web app reaches it through its own API address
    # (on Vercel, the /api rewrite), so the browser never needs the backend's address.
    gateway = str(request.app.url_path_for("test_pattern_gateway", camera_id=str(camera.id))).removesuffix("/session")
    return StreamSession(token=token, expires_in=int(STREAM_TOKEN_TTL.total_seconds()),
                         expires_at=clock.iso(expires_at) or "", gateway_url=gateway, protocol="mock")


def _stream_denied() -> ApiError:
    return ApiError(401, "STREAM_TOKEN_INVALID", "This live-view link is not valid or has expired.")


@router.get("/gateway/test-pattern/{camera_id}/session", response_model=GatewayState,
            name="test_pattern_gateway")
def test_pattern_gateway(request: Request, db: Db, camera_id: str) -> GatewayState:
    """Stand-in for MediaMTX: checks the stream token like the real gateway will, then
    reports the feed state. The browser draws a test pattern (no real video yet)."""
    header = request.headers.get("Authorization", "")
    token = header[7:] if header.startswith("Bearer ") else ""
    grant = db.get(StreamToken, hash_token(token)) if token else None
    # A token opens only the one camera it was issued for, and only for 5 minutes.
    if grant is None or str(grant.camera_id) != camera_id or grant.expires_at <= clock.now():
        raise _stream_denied()
    camera = db.get(Camera, grant.camera_id)
    viewer = db.get(Profile, grant.user_id)
    # Property check: the camera must still belong to the viewer, who must still be active.
    if camera is None or viewer is None or viewer.status != "active" or camera.property.owner_id != viewer.id:
        raise _stream_denied()
    if camera.privacy_mode:
        raise ApiError(403, "PRIVACY_MODE", "Privacy mode is on for this camera, so live view is off.")
    state = {"online": "live", "offline": "offline", "error": "error"}[current_status(camera)[0]]
    return GatewayState(state=state)
