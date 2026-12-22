"""Start the job worker: ``python -m nano.worker``.

``python -m nano.worker --check`` answers "is the worker alive?" for Docker.
"""

from __future__ import annotations

import logging
import signal
import sys
import threading

from nano import storage
from nano.as_user import drop_root
from nano.db import session_scope
from nano.engine.adapter import get_engine
from nano.health import note_worker_alive, worker_alive
from nano.jobs import chores, queue, runner
from nano.migrate import migrate
from nano.models import AppState, now
from nano.settings import get_settings

log = logging.getLogger("nano.worker")
# How long a stopping worker waits for renders that are already paid for: a film may
# take 10 minutes. Docker must be told to wait longer than this (DEPLOY.md: 660 s).
STOP_WAIT_S = 630


def heartbeat() -> None:
    with session_scope() as session:
        facts = {"build": get_settings().build_sha[:12], "folder": storage.folder_id()}
        session.merge(AppState(key="worker", value=facts, updated_at=now()))


def main() -> None:
    logging.basicConfig(level=get_settings().log_level)
    drop_root()
    migrate()
    get_engine()
    stop = threading.Event()
    for name in (signal.SIGTERM, signal.SIGINT):
        signal.signal(name, lambda *_: stop.set())
    queue.start_worker(runner.run_step, chores.EVERY)
    log.info("worker is ready")
    while not stop.wait(0):
        try:
            heartbeat()
            note_worker_alive()
        except Exception:
            log.exception("heartbeat failed")
        stop.wait(20)
    log.info("stopping: finishing the renders that are running")
    queue.stop_worker(STOP_WAIT_S)


if __name__ == "__main__":
    if "--check" in sys.argv:
        sys.exit(0 if worker_alive() else 1)
    main()
