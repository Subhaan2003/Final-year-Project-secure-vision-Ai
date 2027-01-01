"""Endpoints for the ON-PREMISES MACHINE (not for web or mobile).

The machine runs at the home, opens the cameras' RTSP streams and runs the AI.
It authenticates with its own machine token (created by `python -m app.cli
create-machine`) and only sees the cameras of its own property. It is the only
caller that receives camera credentials, because it must connect to the cameras.

The real machine is the service in `/onprem`. `scripts/onprem_simulator.py` can stand in for it.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import clock
from app.cameras import (
    PRIVACY_TEST_MESSAGE,
    TEST_MESSAGES,
    ai_features,
    apply_health,
    credentials_of,
    face_obscured_on,
    finish_job,
    note_report,
    parse_id,
    result_message,
    set_credentials,
    stream_access,
)
from app.config import get_settings
from app.crypto import decrypt_camera_secret, hash_token
from app.db import get_db
from app.errors import ApiError, not_found
from app.events import camera_not_found, event_label, privacy_mode_on, save_event
from app.models import Camera, CameraJob, EvidenceFile, OnPremMachine, Zone
from app.notifications import alert_about
from app.schemas import (
    JobResultRequest,
    MachineCamera,
    MachineCameraList,
    MachineEventRequest,
    MachineEventResponse,
    MachineJob,
    MachineJobList,
    MachineZone,
    StatusReportRequest,
    StatusReportResponse,
    StreamAccess,
    StreamAccessRequest,
    UploadUrlRequest,
    UploadUrlResponse,
)
from app.supabase import SupabaseClient, SupabaseError, SupabaseUnavailable, get_supabase

router = APIRouter(prefix="/machine", tags=["on-premises machine"])
Db = Annotated[Session, Depends(get_db)]
Supa = Annotated[SupabaseClient, Depends(get_supabase)]


def current_machine(request: Request, db: Db) -> OnPremMachine:
    header = request.headers.get("Authorization", "")
    token = header[7:] if header.startswith("Bearer ") else ""
    machine = db.scalar(select(OnPremMachine).where(OnPremMachine.token_hash == hash_token(token))) if token else None
    if machine is None:
        raise ApiError(401, "UNAUTHORIZED", "Unknown machine token.")
    machine.last_seen_at = clock.now()
    return machine


Machine = Annotated[OnPremMachine, Depends(current_machine)]


def _cameras(db: Session, machine: OnPremMachine) -> list[Camera]:
    return list(db.scalars(select(Camera).where(Camera.property_id == machine.property_id)
                           .order_by(Camera.created_at)).unique().all())


def _machine_camera(db: Session, machine: OnPremMachine, camera_id: str) -> Camera:
    key = parse_id(camera_id)
    camera = db.get(Camera, key) if key else None
    if camera is None or camera.property_id != machine.property_id:
        raise camera_not_found()
    return camera


@router.get("/cameras", response_model=MachineCameraList)
def machine_cameras(machine: Machine, db: Db) -> MachineCameraList:
    """The cameras to watch, with their connection details, AI settings and zones."""
    items = []
    cameras = _cameras(db, machine)
    zones: dict[uuid.UUID, list[MachineZone]] = {}
    for z in db.scalars(select(Zone).where(Zone.camera_id.in_([c.id for c in cameras]))
                        .order_by(Zone.created_at, Zone.id)):
        zones.setdefault(z.camera_id, []).append(
            MachineZone(id=str(z.id), name=z.name, kind=z.kind, points=z.points, direction=z.direction))
    for c in cameras:
        if c.credentials is None:
            continue
        url, user, pw = credentials_of(c)
        items.append(MachineCamera(
            id=str(c.id), name=c.name, privacy_mode=c.privacy_mode, rtsp_url=url, username=user, password=pw,
            ai_features=ai_features(c.ai), sensitivity=c.ai.sensitivity, face_obscured=face_obscured_on(c.ai),
            zones=zones.get(c.id, []),
        ))
    db.commit()
    return MachineCameraList(items=items, web_origin=get_settings().web_origin)


@router.post("/status", response_model=StatusReportResponse)
def report_status(machine: Machine, db: Db, body: StatusReportRequest) -> StatusReportResponse:
    """CM-04 / CM-10: what the machine currently sees for each camera. It leaves out cameras in
    privacy mode, because it does not connect to them."""
    own = {c.id: c for c in _cameras(db, machine)}
    updated = 0
    for report in body.cameras:
        camera = own.get(parse_id(report.camera_id) or uuid.UUID(int=0))
        if camera is None:
            continue
        apply_health(camera, report.health, report.unsupported_codec)
        updated += 1
    reported = {parse_id(report.camera_id) for report in body.cameras}
    for camera in own.values():
        if camera.privacy_mode and camera.id not in reported:
            note_report(camera)  # the machine is there; it just may not look at this camera
    if body.software_version is not None:
        machine.software_version = body.software_version
    machine.viewing_url = body.viewing_url  # also when it is left out: then there is no video now
    db.commit()
    return StatusReportResponse(updated=updated, ignored=len(body.cameras) - updated)


@router.get("/jobs", response_model=MachineJobList)
def pending_jobs(machine: Machine, db: Db) -> MachineJobList:
    """Connection tests (CM-03) and new connection details to try (CM-06)."""
    cameras = {c.id: c for c in _cameras(db, machine)}
    jobs = db.scalars(select(CameraJob).where(CameraJob.camera_id.in_(cameras), CameraJob.status == "pending")
                      .order_by(CameraJob.requested_at)).all() if cameras else []
    items = []
    for job in jobs:
        if cameras[job.camera_id].privacy_mode:
            finish_job(job, "failed", PRIVACY_TEST_MESSAGE)  # the camera may not be contacted
            continue
        if job.kind == "connection_change":
            if not (job.candidate_rtsp_url_enc and job.candidate_username_enc and job.candidate_password_enc):
                continue
            url = decrypt_camera_secret(job.candidate_rtsp_url_enc)
            user = decrypt_camera_secret(job.candidate_username_enc)
            pw = decrypt_camera_secret(job.candidate_password_enc)
        else:
            url, user, pw = credentials_of(cameras[job.camera_id])
        items.append(MachineJob(id=str(job.id), camera_id=str(job.camera_id), kind=job.kind,
                                rtsp_url=url, username=user, password=pw))
    db.commit()
    return MachineJobList(items=items)


@router.post("/jobs/{job_id}/result", status_code=204)
def job_result(machine: Machine, db: Db, job_id: str, body: JobResultRequest) -> None:
    key = parse_id(job_id)
    job = db.get(CameraJob, key) if key else None
    camera = db.get(Camera, job.camera_id) if job else None
    if job is None or camera is None or camera.property_id != machine.property_id:
        raise not_found()
    if job.status != "pending":
        raise ApiError(409, "CONFLICT", "This job is already finished.")
    ok = body.health == "ok"
    if job.kind == "connection_change":
        if ok:  # only now do the new details replace the old ones
            assert job.candidate_rtsp_url_enc and job.candidate_username_enc and job.candidate_password_enc
            set_credentials(camera, decrypt_camera_secret(job.candidate_rtsp_url_enc),
                            decrypt_camera_secret(job.candidate_username_enc),
                            decrypt_camera_secret(job.candidate_password_enc))
            apply_health(camera, "ok")
            camera.updated_at = clock.now()
            db.add(CameraJob(camera_id=camera.id, kind="test", status="success", message=TEST_MESSAGES["ok"],
                             completed_at=clock.now()))
        else:  # the new details failed; that says nothing about the camera with its current details
            note_report(camera)
    else:
        apply_health(camera, body.health, body.unsupported_codec)
    finish_job(job, "success" if ok else "failed", result_message(body.health, body.unsupported_codec))
    db.commit()


@router.post("/stream-access", response_model=StreamAccess)
def check_stream_access(machine: Machine, db: Db, body: StreamAccessRequest) -> StreamAccess:
    """LM-04: the machine asks this before it sends video or a picture, and again every few seconds."""
    key = parse_id(body.camera_id)
    camera = db.get(Camera, key) if key else None
    if camera is not None and camera.property_id != machine.property_id:
        camera = None
    access = stream_access(db, body.token, camera)
    db.commit()
    return access


@router.post("/evidence/upload-url", response_model=UploadUrlResponse)
def evidence_upload_url(machine: Machine, db: Db, supabase: Supa, body: UploadUrlRequest) -> UploadUrlResponse:
    """A one-time signed URL to upload one snapshot or clip into the PRIVATE "evidence" bucket."""
    camera = _machine_camera(db, machine, body.camera_id)
    if camera.privacy_mode:
        raise privacy_mode_on()
    ext = {"image/jpeg": "jpg", "image/png": "png", "video/mp4": "mp4"}[body.content_type]
    evidence_id = uuid.uuid4()
    now = clock.now()
    path = f"{camera.property_id}/{camera.id}/{now:%Y/%m/%d}/{evidence_id}.{ext}"
    try:
        url = supabase.storage_signed_upload_url(get_settings().evidence_bucket, path)
    except (SupabaseError, SupabaseUnavailable) as exc:
        raise ApiError(503, "SERVER_ERROR", "Storage is not available right now.") from exc
    db.add(EvidenceFile(id=evidence_id, camera_id=camera.id, kind=body.kind, storage_path=path,
                        content_type=body.content_type, captured_at=now))
    db.commit()
    return UploadUrlResponse(evidence_id=str(evidence_id), path=path, upload_url=url)


@router.post("/events", response_model=MachineEventResponse, status_code=201, responses={
    200: {"model": MachineEventResponse, "description": "Already saved by an earlier request (`duplicate` is true)"},
    404: {"description": "Drop the event. CAMERA_NOT_FOUND"},
    409: {"description": "Drop the event. PRIVACY_MODE, FEATURE_OFF"},
    422: {"description": "Drop the event. EVENT_IN_FUTURE, EVENT_TOO_OLD, ZONE_NOT_FOUND, ZONE_MISMATCH, "
                         "EVIDENCE_NOT_FOUND, VALIDATION_ERROR"},
    401: {"description": "Keep the event and fix the machine token. UNAUTHORIZED"},
    503: {"description": "Keep the event and send it again later, with the same event_id. SERVER_ERROR"},
})
def report_event(machine: Machine, db: Db, response: Response, body: MachineEventRequest) -> MachineEventResponse:
    """One detection. Send it again with the same `event_id` after no answer or any 5xx answer: it is
    never saved twice, and never alerts twice."""
    event, duplicate = save_event(db, machine, body)
    if not duplicate:
        alert_about(db, event)
    db.commit()
    if duplicate:
        response.status_code = 200
    return MachineEventResponse(id=event_label(event), duplicate=duplicate)
