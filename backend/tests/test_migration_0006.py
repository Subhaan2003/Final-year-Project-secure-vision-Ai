"""Upgrade 0005 -> 0006, in its own temporary database on the LOCAL test server."""

from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, text

from tests.test_migration_0003 import old_database as old_database
from tests.test_migration_0005 import COLUMNS


def test_only_adds(old_database: tuple[Engine, Config]) -> None:
    engine, cfg = old_database
    command.upgrade(cfg, "0005")
    machine = text("INSERT INTO onprem_machines (id, property_id, name, token_hash, created_at) "
                   "SELECT gen_random_uuid(), id, 'Machine', md5(random()::text), now() FROM properties")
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
        conn.execute(machine)

    command.upgrade(cfg, "0006")
    with engine.begin() as conn:
        after = conn.execute(COLUMNS).all()
        added = [c for c in after if c not in before]
        assert [c for c in before if c not in after] == []  # nothing changed or removed
        assert {(c.table_name, c.column_name) for c in added if c.table_name != "cleanup_runs"} == {
            ("onprem_machines", "software_version")}
        conn.execute(machine)  # the old API still works after the migration
        assert conn.execute(text("SELECT count(*) FROM onprem_machines WHERE software_version IS NULL")).scalar_one() == 2
        assert conn.execute(text("INSERT INTO cleanup_runs (started_at, finished_at, ok) VALUES (now(), now(), true) "
                                 "RETURNING files_deleted")).scalar_one() == 0
        assert conn.execute(text("SELECT relrowsecurity FROM pg_class WHERE relname = 'cleanup_runs'")).scalar_one()
        for role in ("anon", "authenticated"):
            assert not conn.execute(text("SELECT has_table_privilege(:r, 'public.cleanup_runs', "
                                         "'SELECT, INSERT, UPDATE, DELETE')"), {"r": role}).scalar_one()
            assert not conn.execute(text("SELECT has_sequence_privilege(:r, 'public.cleanup_runs_id_seq', "
                                         "'USAGE, SELECT, UPDATE')"), {"r": role}).scalar_one()

    command.downgrade(cfg, "0005")
    with engine.connect() as conn:
        assert conn.execute(COLUMNS).all() == before
        assert conn.execute(text("SELECT count(*) FROM onprem_machines")).scalar_one() == 2
