"""Upgrade 0002 -> 0003 with existing data, in its own temporary database on the LOCAL test server."""

import os
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, Engine, create_engine, make_url, text
from sqlalchemy.pool import NullPool

from tests.conftest import BACKEND, TEST_DATABASE_URL


@pytest.fixture
def old_database() -> Iterator[tuple[Engine, Config]]:
    name = f"migration_{uuid.uuid4().hex[:12]}"
    server = create_engine(TEST_DATABASE_URL, isolation_level="AUTOCOMMIT", poolclass=NullPool)
    with server.connect() as conn:
        conn.execute(text(f"CREATE DATABASE {name}"))
    url = make_url(TEST_DATABASE_URL).set(database=name)
    engine = create_engine(url, poolclass=NullPool)
    cfg = Config(os.path.join(BACKEND, "alembic.ini"))
    cfg.set_main_option("script_location", os.path.join(BACKEND, "alembic"))
    cfg.attributes["database_url"] = url
    try:
        command.upgrade(cfg, "0002")
        yield engine, cfg
    finally:
        engine.dispose()
        with server.connect() as conn:
            conn.execute(text(f"DROP DATABASE {name} WITH (FORCE)"))


def add_camera(conn: Connection, name: str, *, seen: datetime | None = None, status: str = "offline",
               reason: str | None = None, ai: bool = True) -> None:
    """Exactly the columns the OLD API writes."""
    camera_id = uuid.uuid4()
    conn.execute(text(
        "INSERT INTO cameras (id, property_id, name, status, last_seen_at, error_reason, privacy_mode, created_at, "
        "updated_at) SELECT :i, id, :n, :s, :seen, :reason, false, now(), now() FROM properties"),
        {"i": camera_id, "n": name, "s": status, "seen": seen, "reason": reason})
    if ai:
        conn.execute(text("INSERT INTO ai_settings (camera_id, person_tracking, unauthorized_entry, "
                          "suspicious_activity, fire_smoke) VALUES (:i, true, false, false, true)"), {"i": camera_id})


def test_existing_cameras_get_defaults_and_the_old_api_keeps_working(old_database: tuple[Engine, Config]) -> None:
    engine, cfg = old_database
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO profiles (id, role, full_name, email, phone, status, totp_enabled, "
                          "failed_login_count, created_at, updated_at) VALUES (gen_random_uuid(), 'Homeowner', 'Old', "
                          "'old@example.com', '', 'active', false, 0, now(), now())"))
        conn.execute(text("INSERT INTO properties (id, owner_id, name, address, city, created_at, updated_at) "
                          "SELECT gen_random_uuid(), id, 'Home', 'Street 1', 'Lahore', now(), now() FROM profiles"))
        add_camera(conn, "online", seen=datetime(2026, 12, 29, 10, 0, tzinfo=UTC), status="online")
        add_camera(conn, "never", ai=False)
        add_camera(conn, "bad password", status="error", reason="wrong_password")

    command.upgrade(cfg, "0003")
    with engine.begin() as conn:
        add_camera(conn, "added by the old API after the migration")
        rows = {r.name: r for r in conn.execute(text(
            "SELECT c.name, c.last_seen_at, c.last_report_at, c.updated_at, a.person_tracking, "
            "a.unauthorized_entry, a.sensitivity, a.face_obscured "
            "FROM cameras c JOIN ai_settings a ON a.camera_id = c.id"))}
        assert len(rows) == 4
        assert all((r.sensitivity, r.face_obscured) == ("medium", False) for r in rows.values())
        # Existing switches are kept; a camera that had no settings gets the ones of a new camera.
        assert rows["online"].unauthorized_entry is False and rows["never"].unauthorized_entry is True
        assert rows["online"].last_report_at == rows["online"].last_seen_at
        assert rows["never"].last_report_at is None
        assert rows["bad password"].last_report_at == rows["bad password"].updated_at

    command.downgrade(cfg, "0002")
    with engine.connect() as conn:
        assert conn.execute(text("SELECT count(*) FROM cameras")).scalar_one() == 4
        assert conn.execute(text("SELECT to_regclass('public.zones')")).scalar_one() is None
