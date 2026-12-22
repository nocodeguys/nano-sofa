"""Alembic: how migrations reach the database."""

from alembic import context

from nano.db import get_engine
from nano.models import Base


def _ours(_object: object, name: str | None, kind: str, _reflected: bool, _compare: object) -> bool:
    return kind != "table" or name in Base.metadata.tables


with get_engine().connect() as connection:
    context.configure(connection=connection, target_metadata=Base.metadata, include_object=_ours)
    with context.begin_transaction():
        context.run_migrations()
