"""Database connection and the ``session_scope`` every module uses."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from functools import lru_cache

import sqlalchemy as sa
from sqlalchemy.orm import Session, sessionmaker

from nano.settings import get_settings


@lru_cache
def get_engine() -> sa.Engine:
    return sa.create_engine(get_settings().sqlalchemy_url, pool_size=10, max_overflow=10, pool_pre_ping=True)


@lru_cache
def _factory() -> sessionmaker[Session]:
    return sessionmaker(get_engine(), expire_on_commit=False)


@contextmanager
def session_scope() -> Iterator[Session]:
    """One transaction: commits at the end, rolls back on an error."""
    with _factory()() as session, session.begin():
        yield session


def get_session() -> Iterator[Session]:
    """FastAPI dependency: one transaction per request, committed before the answer leaves."""
    with session_scope() as session:
        yield session
