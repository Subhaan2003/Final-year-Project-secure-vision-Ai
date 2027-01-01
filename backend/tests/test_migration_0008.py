"""Upgrade 0007 -> 0008, in its own temporary database on the LOCAL test server."""

import uuid

from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, select, text
from sqlalchemy.orm import Session

from app.cli import _machine_for
from app.models import Property
from tests.test_migration_0003 import add_camera
from tests.test_migration_0003 import old_database as old_database
from tests.test_migration_0005 import COLUMNS

OLD_TOKEN = text("INSERT INTO stream_tokens (token_hash, camera_id, user_id, expires_at) "
                 "SELECT :h, c.id, p.owner_id, now() + interval '5 minutes' FROM cameras c JOIN properties p ON p.id = c.property_id")


def test_only_adds(old_database: tuple[Engine, Config]) -> None:
    engine, cfg = old_database
    command.upgrade(cfg, "0007")
    user = uuid.uuid4()
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO profiles (id, role, full_name, email, phone, status, totp_enabled, "
                          "failed_login_count, created_at, updated_at) VALUES (:u, 'Homeowner', 'Old', "
                          "'old@example.com', '', 'active', false, 0, now(), now())"), {"u": user})
        conn.execute(text("INSERT INTO properties (id, owner_id, name, address, city, created_at, updated_at) "
                          "SELECT gen_random_uuid(), id, 'Home', 'Street 1', 'Lahore', now(), now() FROM profiles"))
        add_camera(conn, "Gate")
        conn.execute(OLD_TOKEN, {"h": "before"})
        before = conn.execute(COLUMNS).all()
    with Session(engine) as db:  # create-machine of this version, while the live database is still at 0007
        _machine_for(db, db.scalars(select(Property)).one(), "Laptop")
        db.commit()

    command.upgrade(cfg, "0008")
    with engine.begin() as conn:
        after = conn.execute(COLUMNS).all()
        assert [c for c in before if c not in after] == []  # nothing changed or removed
        assert [(c.table_name, c.column_name, c.is_nullable) for c in after if c not in before] == [
            ("onprem_machines", "viewing_url", "YES"), ("stream_tokens", "session_id", "YES")]
        conn.execute(OLD_TOKEN, {"h": "after"})  # the old API still works after the migration
        rls = conn.execute(text("SELECT relname FROM pg_class WHERE relrowsecurity AND relname IN "
                                "('onprem_machines', 'stream_tokens')")).all()
        assert len(rls) == 2
        session = uuid.uuid4()
        conn.execute(text("INSERT INTO user_sessions (id, user_id, access_token_hash, refresh_token_hash, access_expires_at, "
                          "refresh_expires_at, created_at) VALUES (:s, :u, 'a', 'r', now(), now(), now())"),
                     {"s": session, "u": user})
        conn.execute(text("UPDATE stream_tokens SET session_id = :s WHERE token_hash = 'after'"), {"s": session})
        # Signing out (also through the old API) ends the live-view tokens of that sign-in.
        conn.execute(text("DELETE FROM user_sessions"))
        assert conn.execute(text("SELECT token_hash FROM stream_tokens")).scalars().all() == ["before"]

    command.downgrade(cfg, "0007")
    with engine.connect() as conn:
        assert conn.execute(COLUMNS).all() == before
        assert conn.execute(text("SELECT count(*) FROM onprem_machines")).scalar_one() == 1

