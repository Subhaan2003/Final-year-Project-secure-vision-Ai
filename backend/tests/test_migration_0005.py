"""Upgrade 0004 -> 0005, in its own temporary database on the LOCAL test server."""

from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, text

from tests.test_migration_0003 import old_database as old_database

NEW = {"incidents", "incident_events", "incident_notes", "incident_activity", "notifications",
       "notification_settings", "alert_cooldowns"}
COLUMNS = text("SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns "
               "WHERE table_schema = 'public' ORDER BY 1, 2")


def test_only_adds_new_tables(old_database: tuple[Engine, Config]) -> None:
    engine, cfg = old_database
    command.upgrade(cfg, "0004")
    with engine.begin() as conn:
        # Supabase has these roles, and gives them access to every new table and sequence.
        for role in ("anon", "authenticated"):
            if not conn.execute(text("SELECT 1 FROM pg_roles WHERE rolname = :r"), {"r": role}).scalar():
                conn.execute(text(f"CREATE ROLE {role}"))
            conn.execute(text(f"ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO {role}"))
            conn.execute(text(f"ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO {role}"))
        before = conn.execute(COLUMNS).all()
        conn.execute(text("INSERT INTO profiles (id, role, full_name, email, phone, status, totp_enabled, "
                          "failed_login_count, created_at, updated_at) VALUES (gen_random_uuid(), 'Homeowner', 'Old', "
                          "'old@example.com', '', 'active', false, 0, now(), now())"))
        conn.execute(text("INSERT INTO properties (id, owner_id, name, address, city, created_at, updated_at) "
                          "SELECT gen_random_uuid(), id, 'Home', 'Street 1', 'Lahore', now(), now() FROM profiles"))
        event = text("INSERT INTO events (property_id, machine_event_id, type, camera_name, occurred_at, received_at, "
                     "confidence) SELECT id, gen_random_uuid(), 'person', 'Gate', now(), now(), 0.5 FROM properties")
        conn.execute(event)

    command.upgrade(cfg, "0005")
    with engine.begin() as conn:
        after = conn.execute(COLUMNS).all()
        assert [c for c in after if c.table_name not in NEW] == before  # no existing table changed
        assert {c.table_name for c in after} - {c.table_name for c in before} == NEW
        conn.execute(event)  # the old API still saves events after the migration
        number = conn.execute(text(
            "INSERT INTO incidents (property_id, title, severity, camera_name, created_at, updated_at) "
            "SELECT id, 'Test', 'low', 'Gate', now(), now() FROM properties RETURNING id, status")).one()
        assert tuple(number) == (1001, "open")
        for table in NEW:
            assert conn.execute(text("SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass(:t)"),
                                {"t": f"public.{table}"}).scalar_one(), table
        for role in ("anon", "authenticated"):
            for table in NEW:
                assert not conn.execute(text("SELECT has_table_privilege(:r, :t, 'SELECT, INSERT, UPDATE, DELETE')"),
                                        {"r": role, "t": f"public.{table}"}).scalar_one(), table
            for table in ("incidents", "incident_notes", "incident_activity"):
                assert not conn.execute(text("SELECT has_sequence_privilege(:r, :s, 'USAGE, SELECT, UPDATE')"),
                                        {"r": role, "s": f"public.{table}_id_seq"}).scalar_one(), table

    command.downgrade(cfg, "0004")
    with engine.connect() as conn:
        assert conn.execute(COLUMNS).all() == before
        assert conn.execute(text("SELECT count(*) FROM events")).scalar_one() == 2
