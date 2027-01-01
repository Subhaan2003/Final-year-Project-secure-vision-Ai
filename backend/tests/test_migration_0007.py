"""Upgrade 0006 -> 0007, in its own temporary database on the LOCAL test server."""

from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, text

from tests.test_migration_0003 import add_camera
from tests.test_migration_0003 import old_database as old_database
from tests.test_migration_0005 import COLUMNS


def test_only_adds(old_database: tuple[Engine, Config]) -> None:
    engine, cfg = old_database
    command.upgrade(cfg, "0006")
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO profiles (id, role, full_name, email, phone, status, totp_enabled, "
                          "failed_login_count, created_at, updated_at) VALUES (gen_random_uuid(), 'Homeowner', 'Old', "
                          "'old@example.com', '', 'active', false, 0, now(), now())"))
        conn.execute(text("INSERT INTO properties (id, owner_id, name, address, city, created_at, updated_at) "
                          "SELECT gen_random_uuid(), id, 'Home', 'Street 1', 'Lahore', now(), now() FROM profiles"))
        add_camera(conn, "Before")
        before = conn.execute(COLUMNS).all()

    command.upgrade(cfg, "0007")
    with engine.begin() as conn:
        after = conn.execute(COLUMNS).all()
        assert [c for c in before if c not in after] == []  # nothing changed or removed
        assert [(c.table_name, c.column_name) for c in after if c not in before] == [("cameras", "unsupported_codec")]
        add_camera(conn, "After")  # the old API still works after the migration
        assert conn.execute(text("SELECT count(*) FROM cameras WHERE unsupported_codec IS NULL")).scalar_one() == 2
        assert conn.execute(text("SELECT relrowsecurity FROM pg_class WHERE relname = 'cameras'")).scalar_one()

    command.downgrade(cfg, "0006")
    with engine.connect() as conn:
        assert conn.execute(COLUMNS).all() == before
        assert conn.execute(text("SELECT count(*) FROM cameras")).scalar_one() == 2
