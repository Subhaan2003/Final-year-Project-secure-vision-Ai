"""The service against the REAL backend code, on the LOCAL Docker test database (never backend/.env).

    docker compose -f ../backend/docker-compose.test.yml up -d
    python -m pytest -m real_api -n 0

ONPREM_TEST_BACKEND may point to another backend folder, e.g. an older version of the API. Signing in goes through
the stand-in for Supabase that the backend's own tests use; everything else is the real code.
"""

import json
import os
import subprocess
import sys
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx
import pytest

from securevision_onprem import VERSION
from securevision_onprem.api import BackendApi
from securevision_onprem.get_mediamtx import PROGRAM
from securevision_onprem.live import OLD_BACKEND, LiveVideo
from securevision_onprem.service import Service
from tests.conftest import FAST, PASSWORD, USER, CameraServer, FakeTailscale, free_port, wait_for
from tests.test_live import LIMITS

pytestmark = pytest.mark.real_api

REPO = Path(__file__).resolve().parents[2]
BACKEND = Path(os.environ.get("ONPREM_TEST_BACKEND", REPO / "backend"))
PYTHON = REPO / "backend" / ".venv" / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")
SERVER = "postgresql+psycopg://postgres:test@127.0.0.1:54329/"
KNOWS_CODEC = (BACKEND / "alembic" / "versions" / "0007_camera_video_format.py").exists()
KNOWS_VIDEO = (BACKEND / "alembic" / "versions" / "0008_live_video.py").exists()
OWNER, ADMIN = "11111111-aaaa-4aaa-8aaa-111111111111", "22222222-aaaa-4aaa-8aaa-222222222222"

DATABASE = """
import sys
from sqlalchemy import create_engine, text
with create_engine(sys.argv[1] + "postgres", isolation_level="AUTOCOMMIT").connect() as c:
    c.execute(text(sys.argv[2]))
"""
SEED = """
import json, os, sys, uuid
from alembic import command
from alembic.config import Config
backend, port, user, password, owner_id, admin_id = sys.argv[1:]
cfg = Config(os.path.join(backend, "alembic.ini"))
cfg.set_main_option("script_location", os.path.join(backend, "alembic"))
command.upgrade(cfg, "head")
from app.cameras import set_credentials
from app.cli import _machine_for
from app.db import new_session
from app.models import AiSettings, Camera, CameraJob, Profile, Property
with new_session() as db:
    owner = Profile(id=uuid.UUID(owner_id), role="Homeowner", full_name="Test", email="t@example.com", status="active")
    db.add(Profile(id=uuid.UUID(admin_id), role="Administrator", full_name="Admin", email="a@example.com", status="active"))
    home = Property(owner_id=owner.id, name="Home", address="Street 1", city="Lahore")
    db.add(owner); db.flush(); db.add(home); db.flush()
    for name, path, pw, private in (("good", "small", password, False), ("h265", "h265", password, False),
                                    ("wrong", "small", "wrong", False), ("private", "h264", password, True)):
        c = Camera(property=home, name=name, privacy_mode=private)
        c.ai = AiSettings()
        set_credentials(c, f"rtsp://127.0.0.1:{port}/{path}", user, pw)
        db.add(c); db.flush()
        if name != "wrong":
            db.add(CameraJob(camera_id=c.id, kind="test"))
    token = _machine_for(db, home, "Laptop")
    db.commit()
print(token)
"""
RUN = """
import sys
import uvicorn
from app.main import app
from app.supabase import get_supabase
from tests.fake_supabase import FakeSupabase, FakeUser
fake = FakeSupabase()
for user, email in ((sys.argv[2], "t@example.com"), (sys.argv[3], "a@example.com")):
    fake.users[user] = FakeUser(user, email, "Secret123", confirmed=True)
app.dependency_overrides[get_supabase] = lambda: fake
uvicorn.run(app, host="127.0.0.1", port=int(sys.argv[1]), log_level="warning")
"""
LOOK = """
import json
from sqlalchemy import select
from app.cameras import to_camera
from app.db import new_session
from app.models import Camera, OnPremMachine
with new_session() as db:
    cameras = {c.name: to_camera(db, c).model_dump() for c in db.scalars(select(Camera)).unique().all()}
    print(json.dumps({"cameras": cameras, "version": db.scalars(select(OnPremMachine)).one().software_version}))
"""


@pytest.fixture
def real(tmp_path: Path, cameras: CameraServer) -> Iterator[Any]:
    """Starts the API in an empty folder, so that it cannot find any .env file."""
    name = f"onprem_{uuid.uuid4().hex[:12]}"
    key = "MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTIzNDU2Nzg5MDE="  # only for this throw-away database
    env = {k: v for k, v in os.environ.items() if k in ("PATH", "SYSTEMROOT", "TEMP", "TMP", "HOME", "LANG")} | {
        "PYTHONPATH": str(BACKEND), "DATABASE_URL": SERVER + name, "APP_ENV": "test", "EMAIL_MODE": "outbox",
        "SUPABASE_URL": "https://fake.supabase.invalid", "SUPABASE_PUBLISHABLE_KEY": "x", "SUPABASE_SECRET_KEY": "x",
        "CAMERA_CREDENTIALS_KEY": key, "SESSION_ENCRYPTION_KEY": key, "PYTHONIOENCODING": "utf-8"}
    assert not (tmp_path / ".env").exists()

    def script(code: str, *args: str) -> str:
        done = subprocess.run([PYTHON, "-c", code, *args], cwd=tmp_path, env=env, capture_output=True, encoding="utf-8")
        assert done.returncode == 0, done.stderr[-2000:]
        return done.stdout

    port = free_port()
    script(DATABASE, SERVER, f"CREATE DATABASE {name}")
    api = None
    try:
        token = script(SEED, str(BACKEND), str(cameras.port), USER, PASSWORD, OWNER, ADMIN).strip().splitlines()[-1]
        api = subprocess.Popen([PYTHON, "-c", RUN, str(port), OWNER, ADMIN], cwd=tmp_path, env=env)

        def up() -> bool:
            try:
                return httpx.get(f"http://127.0.0.1:{port}/health").is_success
            except httpx.HTTPError:
                return False

        wait_for(up, 30, "the API")
        yield f"http://127.0.0.1:{port}", token, lambda: json.loads(script(LOOK))
    finally:
        if api:
            api.kill()
            api.wait()
        script(DATABASE, SERVER, f"DROP DATABASE IF EXISTS {name} WITH (FORCE)")


def with_video(address: str, token: str, folder: Path, tailscale: FakeTailscale) -> tuple[Service, LiveVideo]:
    api = BackendApi(address, token)
    live = LiveVideo(api, token, folder, PROGRAM, tailscale.command, LIMITS)
    return Service(api, timing=FAST, live=live), live


def test_with_the_real_api(real: Any, tmp_path: Path, tailscale: FakeTailscale) -> None:
    address, token, look = real
    service, _ = with_video(address, token, tmp_path, tailscale)
    service.start()
    try:
        def finished() -> dict[str, Any] | None:
            seen: dict[str, Any] = look()
            c = seen["cameras"]
            tested = all(c[n]["last_test"]["status"] != "pending" for n in ("good", "h265", "private"))
            return seen if tested and c["good"]["status"] == "online" and c["wrong"]["status"] == "error" else None

        seen = wait_for(finished, 30)
        assert service.summary()["backend"] == "Connected"
        if not KNOWS_VIDEO:  # everything of Part 1 works, and it says why there is no video
            assert service.summary()["live_video"] == OLD_BACKEND and tailscale.public() is None
    finally:
        assert service.stop()
    cameras = seen["cameras"]
    assert seen["version"] == VERSION
    assert cameras["good"]["last_test"]["status"] == "success"
    assert cameras["wrong"]["error_reason"] == "wrong_password"
    assert cameras["private"]["last_seen_at"] is None and cameras["private"]["last_test"]["status"] == "failed"
    if KNOWS_CODEC:
        h265 = cameras["h265"]
        assert (h265["status"], h265["error_reason"], h265["unsupported_codec"]) == ("error", None, "H.265")
        assert "it sends H.265 video" in h265["last_test"]["message"]
        assert "Privacy mode is on" in cameras["private"]["last_test"]["message"]
    else:  # the API that is live before the merge: still a correct status, only less precise
        assert (cameras["h265"]["status"], cameras["h265"]["error_reason"]) == ("offline", "no_response")


class Browser:
    """A signed-in browser of the Homeowner (or the Administrator) and its requests."""

    def __init__(self, address: str, email: str = "t@example.com") -> None:
        self.http = httpx.Client(base_url=f"{address}/api/v1")
        answer = self.http.post("/auth/login", json={"email": email, "password": "Secret123"})
        assert answer.status_code == 200, answer.text
        self.http.headers["Authorization"] = f"Bearer {answer.json()['access_token']}"

    def cameras(self) -> dict[str, str]:
        return {c["name"]: c["id"] for c in self.http.get("/cameras").json()["items"]}

    def watch(self, camera: str) -> dict[str, Any]:
        answer = self.http.post(f"/cameras/{camera}/stream-session")
        assert answer.status_code == 200, answer.text
        return dict(answer.json())


@pytest.mark.skipif(not KNOWS_VIDEO, reason="this version of the API has no live video")
def test_live_video_with_the_real_api(real: Any, tmp_path: Path, tailscale: FakeTailscale) -> None:
    """The whole path: real tokens, the real check of every token, real MediaMTX, a local camera."""
    address, machine_token, _ = real
    browser = Browser(address)
    camera = browser.cameras()
    assert browser.watch(camera["good"])["problem"] == "machine_offline"  # the service does not run yet
    service, live = with_video(address, machine_token, tmp_path, tailscale)
    service.start()
    try:
        session = wait_for(lambda: (s := browser.watch(camera["good"]))["token"] and s, 20, "a stream session")
        assert session["gateway_url"] == f"https://{FakeTailscale.NAME}/cameras/{camera['good']}"
        assert session["expires_in"] == 300 and session["protocol"] == "hls"

        def gate(name: str, what: str, token: str) -> httpx.Response:
            return httpx.get(f"http://127.0.0.1:{live.gate.port}/cameras/{camera[name]}/{what}",
                             headers={"Authorization": f"Bearer {token}"}, timeout=15)

        def plays(token: str, name: str = "good") -> bool:
            return bool(gate(name, "session", token).text == '{"state": "live"}')

        token = session["token"]
        wait_for(lambda: plays(token), 20)
        assert gate("good", "video.m3u8", token).is_success and gate("good", "picture.jpg", token).is_success
        assert gate("h265", "session", token).status_code == 401  # another camera of the same home
        renewed = browser.watch(camera["good"])["token"]
        assert renewed != token and plays(renewed) and plays(token) and len(live._viewers) == 1

        # Privacy mode, in the real backend.
        assert browser.http.post(f"/cameras/{camera['good']}/privacy", json={"enabled": True}).is_success
        wait_for(lambda: gate("good", "video.m3u8", renewed).status_code in (403, 503), 5, "ended by privacy mode")
        wait_for(lambda: live._feeds == {}, 5)
        assert browser.http.post(f"/cameras/{camera['good']}/privacy", json={"enabled": False}).is_success

        # One browser signs out: only its own video ends.
        other = Browser(address)
        mine, theirs = browser.watch(camera["good"])["token"], other.watch(camera["good"])["token"]
        wait_for(lambda: plays(mine) and plays(theirs), 20)
        assert browser.http.post("/auth/logout").status_code == 204
        wait_for(lambda: gate("good", "session", mine).status_code == 401, 5, "ended by signing out")
        assert plays(theirs)

        # An Administrator deactivates the account.
        admin = Browser(address, "a@example.com")
        assert admin.http.post(f"/cameras/{camera['good']}/stream-session").status_code == 403  # may not watch
        assert admin.http.post(f"/admin/homeowners/{OWNER}/deactivate").is_success
        wait_for(lambda: gate("good", "session", theirs).status_code == 401, 5, "ended by the deactivation")
    finally:
        assert service.stop()
    assert tailscale.public() is None
