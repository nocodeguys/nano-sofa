"""Runs one step: loads it, calls the engine, stores the outcome.

Safe to start twice. A step runs under a database lock that vanishes with the
process holding it, so after a crash the next start simply does the step again,
and during a release the new worker waits for the old one.
"""

from __future__ import annotations

import logging
import re
import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

import sqlalchemy as sa
from sqlalchemy.exc import DBAPIError, InterfaceError, OperationalError
from sqlalchemy.orm import Session

from nano import batches, catalogue, kinds, storage
from nano.db import get_engine, session_scope
from nano.engine.actions import FATAL_CODES
from nano.engine.adapter import Answer, SendFile
from nano.engine.adapter import get_engine as get_picture_engine
from nano.engine.snapshot import Snapshot
from nano.jobs import queue
from nano.models import CANCELLED, DONE, FAILED, PAUSED, QUEUED, RUNNING, Batch, PastCost, Step, StoredFile, Upload, now
from nano.settings import get_settings

log = logging.getLogger("nano.runner")

# Starts a restart cut off before the step is given up: a photo that kills the
# worker every time must not do so for ever.
MAX_CUT_OFF = 3
_MAYBE_PAID = frozenset({"NETWORK_TIMEOUT", "UNKNOWN"})
_DATABASE_WAITS_S = (2, 5, 15, 30, 60)
_in_progress: set[str] = set()  # steps this process works on
_OUTPUT_URL = re.compile(r"^/api/outputs/([^/?#]+)$")


class MissingFile(Exception):
    pass


@dataclass(frozen=True)
class Order:
    """What the engine needs, and whose cost it is when the photo is deleted meanwhile."""

    action: str
    fields: dict[str, Any]
    files: list[SendFile]
    snap: Snapshot
    kind: str
    model: str
    user_id: int | None


def run_step(step_id: str, run_no: int) -> None:
    with _step_lock(step_id):
        _in_progress.add(step_id)
        try:
            order = _prepare(step_id, run_no)
            if order is None:
                return
            try:
                answer = get_picture_engine().run(order.action, order.fields, order.files, order.snap)
            except Exception as exc:
                log.exception("step %s broke", step_id)
                answer = _own_error("Błąd serwera podczas generowania.", "UNKNOWN", retryable=True, detail=repr(exc))
            _keep(step_id, run_no, answer, order)
        finally:
            _in_progress.discard(step_id)


@contextmanager
def _step_lock(step_id: str, *, wait: bool = True) -> Iterator[bool]:
    """Whoever works on a step holds this. ``wait=False``: gives False when somebody does."""
    with get_engine().connect() as connection:
        connection.execution_options(isolation_level="AUTOCOMMIT")
        key = {"key": f"step:{step_id}"}
        function = "pg_advisory_lock" if wait else "pg_try_advisory_lock"
        mine = connection.scalar(sa.text(f"select {function}(hashtextextended(:key, 0))"), key) is not False
        try:
            yield mine
        finally:
            if mine:
                try:
                    connection.execute(sa.text("select pg_advisory_unlock(hashtextextended(:key, 0))"), key)
                except DBAPIError:  # the connection is gone, and the lock with it
                    connection.invalidate()


def _own_error(text: str, code: str, *, retryable: bool = False, detail: str = "") -> Answer:
    return Answer(500, {"error": text, "error_code": code, "retryable": retryable, "detail_en": detail})


def _locked(session: Session, step_id: str, run_no: int) -> tuple[Batch, Step] | None:
    """The step as it is now, with its batch locked: nobody can pause, stop or delete it
    until this transaction ends. None = deleted, or ordered again."""
    batch_id = session.scalar(sa.select(Step.batch_id).where(Step.id == step_id))
    batch = batches.lock(session, batch_id) if batch_id else None
    step = session.get(Step, step_id, populate_existing=True) if batch else None
    return (batch, step) if batch and step and step.run_no == run_no else None


def _stopped(session: Session, batch: Batch, step: Step) -> bool:
    """The batch was paused or cancelled: the step follows it."""
    if batch.status not in (PAUSED, CANCELLED):
        return False
    step.status = batch.status
    step.finished_at = now() if batch.status == CANCELLED else None
    batches.touch(session, batch)
    return True


def _prepare(step_id: str, run_no: int) -> Order | None:
    try:
        return _begin(step_id, run_no)
    except DBAPIError:  # no database: `repair` orders the step again
        raise
    except Exception as exc:  # without this the step would start again every minute, for ever
        log.exception("step %s could not start", step_id)
        text = "Serwer nie mógł przygotować tego zdjęcia. Przekaż to administratorowi."
        with session_scope() as session:
            found = _locked(session, step_id, run_no)
            if found:
                _store_failure(session, *found, _own_error(text, "NOT_READY", detail=repr(exc)))
        return None


def _begin(step_id: str, run_no: int) -> Order | None:
    """Mark the step as running and collect what the engine needs; None = nothing to do."""
    with session_scope() as session:
        found = _locked(session, step_id, run_no)
        if found is None or found[1].status not in (QUEUED, RUNNING):
            return None  # deleted, cancelled, paused or already done
        batch, step = found
        if _stopped(session, batch, step):
            return None
        if step.starts - step.attempts >= MAX_CUT_OFF:
            text = "Zdjęcie kilka razy przerwał restart serwera. Ponów je albo zmniejsz plik."
            _store_failure(session, batch, step, _own_error(text, "WORKER_RESTARTED"))
            return None
        if storage.disk_usage()["free"] < get_settings().min_free_mb * 1024 * 1024:
            text = "Na serwerze kończy się miejsce na dysku, więc zdjęcie nie zostało zamówione. Usuń stare partie w Historii."
            _store_failure(session, batch, step, _own_error(text, "DISK_FULL"))
            return None
        try:
            files = _collect_files(session, step)
        except MissingFile as exc:
            _store_failure(session, batch, step, _own_error(str(exc), "FILE_MISSING"))
            return None
        version = catalogue.get(session, step.catalogue_version_id or batch.catalogue_version_id)
        snap = catalogue.load(version)
        step.status, step.started_at = RUNNING, now()
        step.starts += 1
        batches.touch(session, batch)
        return Order(step.action, dict(step.fields), files, snap, batch.kind, step.model, step.user_id)


def _collect_files(session: Session, step: Step) -> list[SendFile]:
    result = []
    for entry in step.files:
        if entry.get("upload"):
            upload = session.get(Upload, entry["upload"])
            path = storage.upload_path(upload.path) if upload else None
            name, mime = (upload.name, upload.mime) if upload else ("", "")
        else:
            path = storage.output_path(entry.get("output", ""))
            name = entry.get("output", "")
            mime = storage.MEDIA_TYPES.get(path.suffix.lower(), "") if path else ""
        if path is None or not path.is_file():
            raise MissingFile("Zdjęcia potrzebnego do tego kroku nie ma już na serwerze. Wgraj je ponownie.")
        result.append(SendFile(entry["field"], path, name, mime))
    return result


def _keep(step_id: str, run_no: int, answer: Answer, order: Order) -> None:
    """Store the outcome. It is paid for, so a database that is away for a moment gets a few tries."""
    for wait in (*_DATABASE_WAITS_S, None):
        try:
            return _finish(step_id, run_no, answer, order)
        except (OperationalError, InterfaceError):
            if wait is None:
                raise
            log.warning("no database, step %s is stored again in %s s", step_id, wait)
            time.sleep(wait)


def _cost_of(answer: Answer) -> float:
    return float(answer.data.get("cost") or answer.data.get("total_cost") or 0)


def _finish(step_id: str, run_no: int, answer: Answer, order: Order) -> None:
    with session_scope() as session:
        found = _locked(session, step_id, run_no)
        if found is None:  # deleted in the meantime; the money is spent all the same
            if answer.ok:
                facts = {"user_id": order.user_id, "kind": order.kind, "model": order.model, "status": DONE}
                session.add(PastCost(finished_at=now(), cost=round(_cost_of(answer), 6), **facts))
            return
        batch, step = found
        step.attempts += 1
        if not answer.ok:
            _store_failure(session, batch, step, answer)
            return
        data = answer.data
        step.status, step.finished_at, step.result = DONE, now(), data
        step.cost = round(step.cost + _cost_of(answer), 6)
        step.model = str(data.get("model") or step.model)
        step.error_code = step.error = step.error_detail = ""
        record_files(session, step)
        try:
            with session.begin_nested():
                kinds.after_step(session, batch, step)
        except Exception:  # the finished (and paid) render is kept whatever happens next
            log.exception("could not order what follows step %s", step_id)
        batches.touch(session, batch)


def _may_repeat(step: Step, code: str) -> bool:
    """May the app order this again without asking? Not when the first one may be paid for already:
    an answer that got lost or could not be stored, and films, which cost the most."""
    return code not in _MAYBE_PAID and step.action != "video.generate"


def _store_failure(session: Session, batch: Batch, step: Step, answer: Answer) -> None:
    data = answer.data
    code = str(data.get("error_code") or "UNKNOWN")
    step.error_code, step.error = code[:60], str(data.get("error") or "Nieznany błąd.")[:1000]
    step.error_detail = str(data.get("detail_en") or data.get("error_detail") or "")[:4000]
    step.retryable = bool(data.get("retryable"))
    settings = get_settings()
    if batch.status == CANCELLED:
        step.status, step.finished_at = CANCELLED, now()
    elif code in FATAL_CODES and batch.kind in batches.BATCH_KINDS:
        # The next photo would fail the same way: stop, say why, wait for a person.
        step.status, step.attempts, step.starts = PAUSED, 0, 0
        batches.pause(session, batch, code=code, reason=step.error)
    elif step.retryable and _may_repeat(step, code) and step.attempts < settings.max_attempts:
        if batch.status == PAUSED:
            step.status = PAUSED
        else:
            batches.requeue(session, batch, step, delay_s=settings.retry_wait_s * 3 ** (step.attempts - 1))
    else:
        step.status, step.finished_at = FAILED, now()
    batches.touch(session, batch)


def output_names(value: Any) -> set[str]:
    """Every /api/outputs/… file named anywhere in an engine answer."""
    if isinstance(value, dict):
        return set().union(*(output_names(v) for v in value.values())) if value else set()
    if isinstance(value, list):
        return set().union(*(output_names(v) for v in value)) if value else set()
    match = _OUTPUT_URL.match(value) if isinstance(value, str) else None
    return {match.group(1)} if match else set()


def record_files(session: Session, step: Step) -> None:
    """Remember what the step wrote, for clean-up and backup."""
    folder = get_settings().outputs_dir
    result = step.result or {}
    roles: dict[str, str] = {}
    for name in output_names(result):
        roles[name] = "mask" if name.endswith("_mask.png") else "result"
        stem = name.rsplit(".", 1)[0]
        roles.setdefault(f"{stem}.png", "master")
        roles.setdefault(f"{stem}.raw.png", "raw")
    for field in ("image_ref", "mask_ref"):
        if result.get(field):
            roles.setdefault(str(result[field]), "mask" if field == "mask_ref" else "master")
    for name, role in roles.items():
        path = folder / name
        if path.is_file():
            session.merge(StoredFile(name=name, step_id=step.id, role=role, bytes=path.stat().st_size))


def repair() -> None:
    """Order steps again that say "queued" or "running" while nobody works on them.

    They come from a worker that was killed while another one was already running, or
    from a database that went away at the wrong moment.
    """
    with session_scope() as session:
        cutoff = now() - timedelta(minutes=2)
        started = sa.func.coalesce(Step.started_at, Step.queued_at)
        query = sa.select(Step).where(Step.status.in_((QUEUED, RUNNING)), started < cutoff)
        steps = session.scalars(query).all()
        waiting = queue.waiting_ids(session, [queue.workflow_id(s) for s in steps])
        lost = [(s.id, s.run_no) for s in steps if queue.workflow_id(s) not in waiting]
    for step_id, run_no in lost:
        if step_id in _in_progress:
            continue
        with _step_lock(step_id, wait=False) as free:
            if free:
                _order_again(step_id, run_no)


def _order_again(step_id: str, run_no: int) -> None:
    with session_scope() as session:
        found = _locked(session, step_id, run_no)
        if found is None or found[1].status not in (QUEUED, RUNNING):
            return  # it ended a moment ago
        if not _stopped(session, *found):
            log.warning("step %s was lost by the queue, queued again", step_id)
            batches.requeue(session, *found)
