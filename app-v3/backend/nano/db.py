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
    settings = get_settings()
    # Every running step holds one connection for its lock and needs a second one now and then.
    steps = settings.batch_concurrency + settings.single_concurrency + settings.video_concurrency
    return sa.create_engine(settings.sqlalchemy_url, pool_size=10, max_overflow=10 + steps, pool_pre_ping=True)


@lru_cache
def _factory() -> sessionmaker[Session]:
    return sessionmaker(get_engine(), expire_on_commit=False)


@contextmanager
def session_scope() -> Iterator[Session]:
    """One transaction: commits at the end, rolls back on an error."""
    with _factory()() as session, session.begin():
        yield session
