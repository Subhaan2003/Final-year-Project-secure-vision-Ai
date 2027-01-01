"""The service against the REAL backend code, on the LOCAL Docker test database (never backend/.env).

    docker compose -f ../backend/docker-compose.test.yml up -d
    python -m pytest -m real_api -n 0

ONPREM_TEST_BACKEND may point to another backend folder, e.g. an older version of the API.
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

from securevision_onprem.api import BackendApi
from securevision_onprem.service import Service
from tests.conftest import FAST, PASSWORD, USER, CameraServer, free_port, wait_for

pytestmark = pytest.mark.real_api

REPO = Path(__file__).resolve().parents[2]
BACKEND = Path(os.environ.get("ONPREM_TEST_BACKEND", REPO / "backend"))
PYTHON = REPO / "backend" / ".venv" / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")
SERVER = "postgresql+psycopg://postgres:test@127.0.0.1:54329/"
KNOWS_CODEC = (BACKEND / "alembic" / "versions" / "0007_camera_video_format.py").exists()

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
backend, port, user, password = sys.argv[1:]
cfg = Config(os.path.join(backend, "alembic.ini"))
cfg.set_main_option("script_location", os.path.join(backend, "alembic"))
command.upgrade(cfg, "head")
from app.cameras import set_credentials
from app.cli import _machine_for
from app.db import new_session
from app.models import AiSettings, Camera, CameraJob, Profile, Property
with new_session() as db:
    owner = Profile(id=uuid.uuid4(), role="Homeowner", full_name="Test", email="t@example.com", status="active")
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
        token = script(SEED, str(BACKEND), str(cameras.port), USER, PASSWORD).strip().splitlines()[-1]
        api = subprocess.Popen([PYTHON, "-m", "uvicorn", "app.main:app", "--port", str(port), "--log-level", "warning"],
                               cwd=tmp_path, env=env)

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


def test_with_the_real_api(real: Any) -> None:
    address, token, look = real
    service = Service(BackendApi(address, token), timing=FAST)
    service.start()
    try:
        def finished() -> dict[str, Any] | None:
            seen: dict[str, Any] = look()
            c = seen["cameras"]
            tested = all(c[n]["last_test"]["status"] != "pending" for n in ("good", "h265", "private"))
            return seen if tested and c["good"]["status"] == "online" and c["wrong"]["status"] == "error" else None

        seen = wait_for(finished, 30)
        assert service.summary()["backend"] == "Connected"
    finally:
        assert service.stop()
    cameras = seen["cameras"]
    assert seen["version"] == "onprem-0.1.0"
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
