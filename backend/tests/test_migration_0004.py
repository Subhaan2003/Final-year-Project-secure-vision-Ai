"""Upgrade 0003 -> 0004, in its own temporary database on the LOCAL test server."""

from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, text

from tests.test_migration_0003 import add_camera
from tests.test_migration_0003 import old_database as old_database


def test_only_adds_the_events_table(old_database: tuple[Engine, Config]) -> None:
    engine, cfg = old_database
    command.upgrade(cfg, "0003")
    with engine.begin() as conn:
        # Supabase has these roles, and gives them access to every new table and sequence.
        for role in ("anon", "authenticated"):
            if not conn.execute(text("SELECT 1 FROM pg_roles WHERE rolname = :r"), {"r": role}).scalar():
                conn.execute(text(f"CREATE ROLE {role}"))
            conn.execute(text(f"ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO {role}"))
            conn.execute(text(f"ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO {role}"))
        before = conn.execute(text("SELECT table_name, column_name, data_type, is_nullable FROM "
                                   "information_schema.columns WHERE table_schema = 'public' ORDER BY 1, 2")).all()
        conn.execute(text("INSERT INTO profiles (id, role, full_name, email, phone, status, totp_enabled, "
                          "failed_login_count, created_at, updated_at) VALUES (gen_random_uuid(), 'Homeowner', 'Old', "
                          "'old@example.com', '', 'active', false, 0, now(), now())"))
        conn.execute(text("INSERT INTO properties (id, owner_id, name, address, city, created_at, updated_at) "
                          "SELECT gen_random_uuid(), id, 'Home', 'Street 1', 'Lahore', now(), now() FROM profiles"))
        add_camera(conn, "before")

    command.upgrade(cfg, "0004")
    with engine.begin() as conn:
        after = conn.execute(text("SELECT table_name, column_name, data_type, is_nullable FROM "
                                  "information_schema.columns WHERE table_schema = 'public' AND table_name <> 'events' "
                                  "ORDER BY 1, 2")).all()
        assert after == before  # no existing table changed
        add_camera(conn, "added by the old API after the migration")
        number = conn.execute(text(
            "INSERT INTO events (property_id, machine_event_id, type, camera_name, occurred_at, received_at, "
            "confidence) SELECT id, gen_random_uuid(), 'person', 'before', now(), now(), 0.5 FROM properties "
            "RETURNING id, simulated, review_status")).one()
        assert tuple(number) == (1001, False, "unreviewed")
        assert conn.execute(text("SELECT relrowsecurity FROM pg_class WHERE relname = 'events'")).scalar_one()
        for role in ("anon", "authenticated"):
            assert not conn.execute(text(f"SELECT has_table_privilege('{role}', 'public.events', 'SELECT')")).scalar_one()
            assert not conn.execute(
                text(f"SELECT has_sequence_privilege('{role}', 'public.events_id_seq', 'USAGE')")).scalar_one()

    command.downgrade(cfg, "0003")
    with engine.connect() as conn:
        assert conn.execute(text("SELECT count(*) FROM cameras")).scalar_one() == 2
        assert conn.execute(text("SELECT to_regclass('public.events')")).scalar_one() is None
