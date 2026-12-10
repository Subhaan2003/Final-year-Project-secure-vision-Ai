"""Database engine and per-request session (SQLAlchemy 2, psycopg 3)."""

from collections.abc import Iterator
from functools import lru_cache

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker

from app.config import get_settings


@lru_cache
def get_engine() -> Engine:
    # pool_pre_ping: Supabase's pooler closes idle connections.
    # hide_parameters: SQL errors never print values (emails, encrypted secrets) to logs.
    return create_engine(
        get_settings().sqlalchemy_url(), pool_pre_ping=True, pool_size=5, max_overflow=5, hide_parameters=True
    )


@lru_cache
def _session_factory() -> sessionmaker[Session]:
    return sessionmaker(bind=get_engine(), expire_on_commit=False)


def new_session() -> Session:
    return _session_factory()()


def get_db() -> Iterator[Session]:
    """FastAPI dependency: one session per request, rolled back on errors."""
    session = new_session()
    try:
        yield session
    finally:
        session.close()
