"""Migrations match the models, RLS is on for every public table, and database-level rules hold."""

import os

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from tests.conftest import BACKEND


def test_models_and_migrations_agree() -> None:
    cfg = Config(os.path.join(BACKEND, "alembic.ini"))
    cfg.set_main_option("script_location", os.path.join(BACKEND, "alembic"))
    command.check(cfg)  # raises if a model change has no migration


def test_rls_is_on_for_every_public_table(db: Session) -> None:
    rows = db.execute(text(
        "SELECT c.relname, c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
        "WHERE n.nspname = 'public' AND c.relkind = 'r'")).all()
    assert len(rows) >= 18
    assert [name for name, rls in rows if not rls] == []
    policies = db.execute(text("SELECT count(*) FROM pg_policies WHERE schemaname = 'public'")).scalar_one()
    assert policies == 0


def test_platform_settings_defaults_and_ranges(db: Session) -> None:
    row = db.execute(text("SELECT retention_days, session_idle_timeout_minutes, alert_cooldown_minutes "
                          "FROM platform_settings")).one()
    assert tuple(row) == (30, 30, 5)
    with pytest.raises(IntegrityError):
        db.execute(text("UPDATE platform_settings SET retention_days = 120"))
    db.rollback()
    with pytest.raises(IntegrityError):
        db.execute(text("INSERT INTO platform_settings (id, retention_days, session_idle_timeout_minutes, "
                        "alert_cooldown_minutes, updated_at) VALUES (2, 30, 30, 5, now())"))
    db.rollback()
