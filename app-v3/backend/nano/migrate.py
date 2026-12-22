"""Bring the database up to date: tables, queue tables, first admin, first catalogue.

Runs at every start of the web app and the worker. A database lock lets the
second one wait for the first.
"""

from __future__ import annotations

import logging
import time
from pathlib import Path

import sqlalchemy as sa
from alembic import command
from alembic.config import Config

from nano import catalogue, security
from nano.as_user import drop_root
from nano.db import get_engine, session_scope
from nano.jobs import queue
from nano.storage import make_folders

log = logging.getLogger("nano.migrate")


def alembic_config() -> Config:
    config = Config()
    config.set_main_option("script_location", str(Path(__file__).parent / "migrations"))
    return config


def migrate() -> None:
    make_folders()
    with get_engine().connect() as connection:
        connection.execution_options(isolation_level="AUTOCOMMIT")
        # Ask again and again; do not wait inside one statement (pg_advisory_lock): the
        # queue library builds indexes "concurrently", which waits for every statement
        # that is running, also for that one. Both processes would wait for ever.
        while not connection.scalar(sa.text("select pg_try_advisory_lock(727001)")):
            time.sleep(0.5)
        try:
            command.upgrade(alembic_config(), "head")
            queue.migrate()
            with session_scope() as session:
                if catalogue.seed(session):
                    log.info("catalogue: version 1 created from the code repository")
                if security.create_first_admin(session):
                    log.info("accounts: first administrator created")
        finally:
            connection.execute(sa.text("select pg_advisory_unlock(727001)"))


if __name__ == "__main__":
    logging.basicConfig(level="INFO")
    drop_root()
    migrate()
