"""Test setup: a LOCAL PostgreSQL in Docker (docker-compose.test.yml) and a fake
Supabase. The real Supabase project is never used here."""

import os

from cryptography.fernet import Fernet

# Must be set before the app is imported (settings are cached).
TEST_DATABASE_URL = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+psycopg://postgres:test@127.0.0.1:54329/securevision_test"
)
os.environ.update({
    "DATABASE_URL": TEST_DATABASE_URL,
    "APP_ENV": "test",
    "SUPABASE_URL": "https://fake.supabase.co",
    "SUPABASE_PUBLISHABLE_KEY": "sb_publishable_test",
    "SUPABASE_SECRET_KEY": "sb_secret_test",
    "CAMERA_CREDENTIALS_KEY": Fernet.generate_key().decode(),
    "SESSION_ENCRYPTION_KEY": Fernet.generate_key().decode(),
    "WEB_ORIGIN": "http://localhost:3000",
    # Override backend/.env, so the tests can never send real email.
    "EMAIL_MODE": "outbox",
    "MAINTENANCE_TOKEN": "",
    "SMTP_HOST": "", "SMTP_PORT": "", "SMTP_USERNAME": "", "SMTP_PASSWORD": "", "SMTP_FROM_NAME": "",
})

import uuid  # noqa: E402
from collections.abc import Iterator  # noqa: E402
from dataclasses import dataclass  # noqa: E402
from typing import Any  # noqa: E402

import pyotp  # noqa: E402
import pytest  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app import clock  # noqa: E402
from app.db import get_engine, new_session  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Profile, UserPreferences  # noqa: E402
from app.supabase import get_supabase  # noqa: E402
from tests.fake_supabase import FakeSupabase  # noqa: E402

API = "/api/v1"
BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


@pytest.fixture(scope="session", autouse=True)
def migrated_database() -> Iterator[None]:
    engine = get_engine()
    try:
        with engine.begin() as conn:
            conn.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public;"))
    except Exception as exc:  # pragma: no cover - explains the usual setup mistake
        pytest.exit(f"Test database not reachable ({type(exc).__name__}). Start it with: "
                    "docker compose -f docker-compose.test.yml up -d", returncode=2)
    cfg = Config(os.path.join(BACKEND, "alembic.ini"))
    cfg.set_main_option("script_location", os.path.join(BACKEND, "alembic"))
    command.upgrade(cfg, "head")
    yield


TABLES = ("cleanup_runs, notifications, notification_settings, alert_cooldowns, incident_activity, incident_notes, "
          "incident_events, incidents, events, zones, evidence_files, onprem_machines, stream_tokens, camera_jobs, ai_settings, "
          "camera_credentials, cameras, properties, audit_log, login_attempts, outbox_emails, password_links, mfa_challenges, user_sessions, "
          "user_preferences, profiles")


@pytest.fixture(autouse=True)
def clean_database() -> Iterator[None]:
    with get_engine().begin() as conn:
        conn.execute(text(f"TRUNCATE {TABLES} CASCADE"))
        # CASCADE from profiles also empties platform_settings (updated_by); put the default row back.
        conn.execute(text("INSERT INTO platform_settings (id, retention_days, session_idle_timeout_minutes, "
                          "alert_cooldown_minutes, updated_at) VALUES (1, 30, 30, 5, now()) "
                          "ON CONFLICT (id) DO UPDATE SET retention_days=30, session_idle_timeout_minutes=30, "
                          "alert_cooldown_minutes=5, updated_by=NULL"))
    clock.reset()
    yield
    clock.reset()


@pytest.fixture
def supabase() -> Iterator[FakeSupabase]:
    fake = FakeSupabase()
    app.dependency_overrides[get_supabase] = lambda: fake
    yield fake
    app.dependency_overrides.clear()


@pytest.fixture
def client(supabase: FakeSupabase) -> TestClient:
    return TestClient(app, base_url="http://localhost:8000")


@pytest.fixture
def db() -> Iterator[Session]:
    with new_session() as session:
        yield session


@dataclass
class Account:
    id: str
    email: str
    password: str
    role: str


PASSWORD = "Secret123"


def make_user(supabase: FakeSupabase, *, role: str = "Homeowner", email: str | None = None,
              password: str | None = PASSWORD, status: str = "active", name: str = "Test Person",
              phone: str = "+92 300 1234567") -> Account:
    email = email or f"{uuid.uuid4().hex[:8]}@example.com"
    uid = supabase.add_user(email, password, confirmed=password is not None)
    with new_session() as s:
        user = Profile(id=uuid.UUID(uid), role=role, full_name=name, email=email,
                       phone=phone if role == "Homeowner" else "", status=status,
                       password_set_at=clock.now() if password else None)
        user.preferences = UserPreferences(live_layout="2x2")
        s.add(user)
        s.commit()
    if status == "deactivated":
        supabase.users[uid].banned = True
    return Account(uid, email, password or "", role)


def login(client: TestClient, account: Account) -> dict[str, str]:
    """Signs in and returns the Authorization header."""
    res = client.post(f"{API}/auth/login", json={"email": account.email, "password": account.password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def totp_code(supabase: FakeSupabase, account: Account) -> str:
    factor = next(f for f in supabase.users[account.id].factors.values() if f["status"] == "verified")
    return str(pyotp.TOTP(factor["secret"]).now())


def wrong_code(right: str) -> str:
    return f"{(int(right) + 500000) % 1000000:06d}"


@pytest.fixture
def admin(supabase: FakeSupabase) -> Account:
    return make_user(supabase, role="Administrator", email="admin@securevision.test", name="Platform Administrator")


@pytest.fixture
def homeowner(supabase: FakeSupabase) -> Account:
    return make_user(supabase, email="ayesha@example.com", name="Ayesha Khan")


@pytest.fixture
def other_homeowner(supabase: FakeSupabase) -> Account:
    return make_user(supabase, email="bilal@example.com", name="Bilal Ahmed")


def make_property(client: TestClient, headers: dict[str, str], name: str = "Home") -> dict[str, Any]:
    res = client.post(f"{API}/properties", headers=headers,
                      json={"name": name, "address": "House 12, Street 4", "city": "Lahore"})
    assert res.status_code == 201, res.text
    return dict(res.json())


CAMERA_SECRET_URL = "rtsp://192.168.77.123:554/very-secret-stream"
CAMERA_SECRET_USER = "cam-user-XYZ"
CAMERA_SECRET_PASSWORD = "cam-pass-QWERTY-987"


def make_camera(client: TestClient, headers: dict[str, str], property_id: str, name: str = "Front gate",
                rtsp_url: str = CAMERA_SECRET_URL) -> dict[str, Any]:
    res = client.post(f"{API}/cameras", headers=headers, json={
        "property_id": property_id, "name": name, "location_label": "Gate",
        "rtsp_url": rtsp_url, "username": CAMERA_SECRET_USER, "password": CAMERA_SECRET_PASSWORD,
    })
    assert res.status_code == 201, res.text
    return dict(res.json())


def outbox_link(db: Session, email: str) -> str:
    row = db.execute(text("SELECT link FROM outbox_emails WHERE to_email = :e ORDER BY sent_at DESC LIMIT 1"),
                     {"e": email}).scalar_one()
    return str(row)


def link_token(link: str) -> str:
    from urllib.parse import parse_qs, urlsplit

    return parse_qs(urlsplit(link).query)["token"][0]
