"""The job queue. The only file that knows about the DBOS library.

A step row and its queue entry are written in the same database transaction, so
neither exists without the other. DBOS restarts jobs that a crash cut off; the
runner (``nano.jobs.runner``) makes sure that a second start does no harm.
"""

from __future__ import annotations

import logging
import threading
import time
from collections.abc import Callable
from functools import lru_cache
from typing import Any, Literal

import sqlalchemy as sa
from dbos import DBOS, DBOSClient, EnqueueOptions
from sqlalchemy.orm import Session

from nano.db import get_engine
from nano.models import Step
from nano.settings import get_settings

log = logging.getLogger("nano.queue")

# A film takes minutes and a batch hours, so neither may keep a person waiting who
# wants one picture: each has its own queue.
Lane = Literal["batch", "single", "video"]
_WORKFLOW = "run_step"
# Fixed on purpose: a new release must pick up the jobs of the old one.
_APP_VERSION = "1"
_WAITING = ["ENQUEUED", "DELAYED"]
_LIVE = [*_WAITING, "PENDING"]


def _url() -> str:
    return get_settings().sqlalchemy_url.replace("postgresql+psycopg://", "postgresql://")


def migrate() -> None:
    """Create or update the library's own tables (schema ``dbos``)."""
    DBOS.migrate(_url())


@lru_cache
def _client() -> DBOSClient:
    return DBOSClient(system_database_engine=get_engine())


def workflow_id(step: Step) -> str:
    return f"{step.id}-{step.run_no}"


def enqueue(session: Session, step: Step, *, lane: Lane, delay_s: float = 0) -> None:
    """Queue one run of a step inside the caller's transaction."""
    session.flush()
    options: EnqueueOptions = {
        "workflow_name": _WORKFLOW,
        "queue_name": lane,
        "workflow_id": workflow_id(step),
        "app_version": _APP_VERSION,
    }
    if delay_s > 0:
        options["delay_seconds"] = delay_s
    _client().enqueue_in_transaction(session, options, step.id, step.run_no)


def waiting_ids(session: Session, ids: list[str]) -> set[str]:
    """Which of these queue entries nobody has taken yet."""
    if not ids:
        return set()
    query = sa.text(
        "select workflow_uuid from dbos.workflow_status where workflow_uuid = any(:ids) and status = any(:s)"
    )
    return set(session.scalars(query, {"ids": ids, "s": _WAITING}))


def forget_finished(days: int) -> int:
    """Drop the library's notes about jobs that ended long ago (one row per render
    and one per minute for ``repair``). The steps themselves stay in our tables."""
    query = sa.text(
        "select workflow_uuid from dbos.workflow_status"
        " where not (status = any(:live)) and updated_at < :before limit 2000"
    )
    before = int((time.time() - days * 86400) * 1000)
    count = 0
    while True:
        with get_engine().connect() as connection:
            ids = list(connection.scalars(query, {"live": _LIVE, "before": before}))
        if not ids:
            return count
        _client().delete_workflows(ids)
        count += len(ids)


def start_worker(run_step: Callable[[str, int], None], every: list[tuple[str, str, Callable[[], None]]]) -> None:
    """Start taking jobs. ``every``: (name, cron line, function) for regular chores."""
    settings = get_settings()
    DBOS(
        config={
            "name": "nano-sofa",
            "system_database_url": _url(),
            "application_version": _APP_VERSION,
            "executor_id": "worker",
            "log_level": "WARNING",
        }
    )

    @DBOS.workflow(name=_WORKFLOW, max_recovery_attempts=20)
    def workflow(step_id: str, run_no: int) -> None:
        # As a step of the workflow: the library allows only steps to queue more work,
        # and a failed render queues its next attempt.
        DBOS.run_step({"name": _WORKFLOW}, run_step, step_id, run_no)

    chores: list[tuple[str, str, Any]] = []
    for name, cron, function in every:
        chores.append((name, cron, _chore(name, function)))
    DBOS.launch()
    at_once: dict[Lane, int] = {
        "batch": settings.batch_concurrency,
        "single": settings.single_concurrency,
        "video": settings.video_concurrency,
    }
    for lane, number in at_once.items():
        DBOS.register_queue(lane, worker_concurrency=number, polling_interval_sec=0.4)
    DBOS.apply_schedules(
        [{"schedule_name": name, "workflow_fn": chore, "schedule": cron} for name, cron, chore in chores]
    )


def _chore(name: str, function: Callable[[], None]) -> Any:
    busy = threading.Lock()

    @DBOS.workflow(name=f"chore_{name}")
    def chore(_scheduled: Any, _context: Any) -> None:
        if not busy.acquire(blocking=False):
            return
        try:
            DBOS.run_step({"name": name}, function)  # a step, because the repair queues lost work again
        except Exception:
            log.exception("chore %s failed", name)
        finally:
            busy.release()

    return chore


def stop_worker(wait_s: int) -> None:
    """Take no new jobs and give the running ones time to finish."""
    DBOS.destroy(workflow_completion_timeout_sec=wait_s)
