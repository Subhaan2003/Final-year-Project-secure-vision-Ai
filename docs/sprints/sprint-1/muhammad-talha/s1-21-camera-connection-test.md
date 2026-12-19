# S1-21 — Camera connection test (CM-03)

> **Documentation only — not executable implementation.** Part of the Sprint 1 code reference for Muhammad Talha; see the [index](README.md). The working code is in the source files named below.

Source path: `backend/app/routers/cameras.py`

```python
# @router.post("/cameras/{camera_id}/test", response_model=CameraOut, status_code=202)
# def test_camera(owner: HomeownerUser, db: Db, camera_id: str) -> CameraOut:
#     """CM-03: queued for the on-premises machine, which reports back. Poll GET for the result."""
#     camera = own_camera(db, owner, camera_id)
#     if pending_job(db, camera, "test"):
#         raise ApiError(409, "CONFLICT", "A connection test is already running for this camera.")
#     db.add(CameraJob(camera_id=camera.id, kind="test"))
#     db.commit()
#     return to_camera(db, camera)
```

Source path: `backend/app/cameras.py`

```python
# TEST_MESSAGES = {
#     "ok": "The on-premises machine connected to the camera stream.",
#     "no_response": "The camera did not respond to the on-premises machine (connection timed out).",
#     "auth_failed": "The camera rejected the username or password.",
# }
#
#
# def expire_stale_jobs(db: Session, camera: Camera) -> None:
#     """A job the machine never answered fails after the timeout (so the Homeowner can retry)."""
#     limit = clock.now() - timedelta(seconds=get_settings().machine_job_timeout_seconds)
#     stale = db.scalars(select(CameraJob).where(
#         CameraJob.camera_id == camera.id, CameraJob.status == "pending", CameraJob.requested_at < limit
#     )).all()
#     for job in stale:
#         finish_job(job, "failed", NO_MACHINE_MESSAGE)
#     if stale:
#         db.commit()
#
#
# def apply_health(camera: Camera, health: str) -> None:
#     now = clock.now()
#     if health == "ok":
#         camera.status, camera.error_reason, camera.last_seen_at = "online", None, now
#     elif health == "no_response":
#         camera.status, camera.error_reason = "offline", "no_response"
#     else:
#         camera.status, camera.error_reason = "error", "wrong_password"
```

Source path: `backend/app/routers/machine.py`

```python
# @router.post("/jobs/{job_id}/result", status_code=204)
# def job_result(machine: Machine, db: Db, job_id: str, body: JobResultRequest) -> None:
#     """The on-premises machine reports the test result over an authenticated channel."""
#     key = parse_id(job_id)
#     job = db.get(CameraJob, key) if key else None
#     camera = db.get(Camera, job.camera_id) if job else None
#     if job is None or camera is None or camera.property_id != machine.property_id:
#         raise not_found()
#     if job.status != "pending":
#         raise ApiError(409, "CONFLICT", "This job is already finished.")
#     ok = body.health == "ok"
#     apply_health(camera, body.health)
#     finish_job(job, "success" if ok else "failed", TEST_MESSAGES[body.health])
#     db.commit()
```

## Tests for the working code

`backend/tests/test_cameras.py`, `web/src/features/cameras/test-camera.test.tsx`
