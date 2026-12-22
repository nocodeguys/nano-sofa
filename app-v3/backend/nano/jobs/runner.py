"""Runs one step: loads it, calls the engine, stores the outcome.

Safe to start twice. A step runs under a database lock that vanishes with the
process holding it, so after a crash the next start simply does the step again,
and during a release the new worker waits for the old one.
"""

from __future__ import annotations

import logging
import re
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import sqlalchemy as sa
from sqlalchemy.orm import Session

from nano import batches, catalogue, kinds, storage
from nano.db import get_engine, session_scope
from nano.engine.actions import FATAL_CODES
from nano.engine.adapter import Answer, SendFile
from nano.engine.adapter import get_engine as get_picture_engine
from nano.engine.snapshot import Snapshot
from nano.jobs import queue
from nano.models import CANCELLED, DONE, FAILED, PAUSED, QUEUED, RUNNING, Batch, Step, StoredFile, Upload, now
from nano.settings import get_settings

log = logging.getLogger("nano.runner")

# Starts a restart cut off before the step is given up: a photo that kills the
# worker every time must not do so for ever.
MAX_CUT_OFF = 3
_OUTPUT_URL = re.compile(r"^/api/outputs/([^/?#]+)$")


class MissingFile(Exception):
    pass


def run_step(step_id: str, run_no: int) -> None:
    with _step_lock(step_id):
        order = _begin(step_id, run_no)
        if order is None:
            return
        action, fields, files, snap = order
        try:
            answer = get_picture_engine().run(action, fields, files, snap)
        except Exception as exc:
            log.exception("step %s broke", step_id)
            answer = _own_error("Błąd serwera podczas generowania.", "UNKNOWN", retryable=True, detail=repr(exc))
        _finish(step_id, run_no, answer)


@contextmanager
def _step_lock(step_id: str) -> Iterator[None]:
    with get_engine().connect() as connection:
        connection.execution_options(isolation_level="AUTOCOMMIT")
        key = {"key": f"step:{step_id}"}
        connection.execute(sa.text("select pg_advisory_lock(hashtextextended(:key, 0))"), key)
        try:
            yield
        finally:
            connection.execute(sa.text("select pg_advisory_unlock(hashtextextended(:key, 0))"), key)


def _own_error(text: str, code: str, *, retryable: bool = False, detail: str = "") -> Answer:
    return Answer(500, {"error": text, "error_code": code, "retryable": retryable, "detail_en": detail})


def _begin(step_id: str, run_no: int) -> tuple[str, dict[str, Any], list[SendFile], Snapshot] | None:
    """Mark the step as running and collect what the engine needs; None = nothing to do."""
    with session_scope() as session:
        step = session.get(Step, step_id)
        if step is None or step.run_no != run_no or step.status not in (QUEUED, RUNNING):
            return None  # deleted, cancelled, paused or already done
        batch = batches.lock(session, step.batch_id)
        if batch is None or batch.status == CANCELLED:
            return None
        if step.starts - step.attempts >= MAX_CUT_OFF:
            text = "Zdjęcie kilka razy przerwał restart serwera. Ponów je albo zmniejsz plik."
            _store_failure(session, batch, step, _own_error(text, "WORKER_RESTARTED"))
            return None
        try:
            files = _collect_files(session, step)
        except MissingFile as exc:
            _store_failure(session, batch, step, _own_error(str(exc), "FILE_MISSING"))
            return None
        step.status, step.started_at = RUNNING, now()
        step.starts += 1
        batches.touch(session, batch)
        version = catalogue.get(session, step.catalogue_version_id or batch.catalogue_version_id)
        return step.action, dict(step.fields), files, catalogue.load(version)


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


def _finish(step_id: str, run_no: int, answer: Answer) -> None:
    with session_scope() as session:
        step = session.get(Step, step_id)
        if step is None or step.run_no != run_no:
            return  # the batch was deleted in the meantime
        batch = batches.lock(session, step.batch_id)
        if batch is None:
            return
        step.attempts += 1
        if not answer.ok:
            _store_failure(session, batch, step, answer)
            return
        data = answer.data
        step.status, step.finished_at, step.result = DONE, now(), data
        step.cost = round(step.cost + float(data.get("cost") or data.get("total_cost") or 0), 6)
        step.model = str(data.get("model") or step.model)
        step.error_code = step.error = step.error_detail = ""
        record_files(session, step)
        try:
            with session.begin_nested():
                kinds.after_step(session, batch, step)
        except Exception:  # the finished (and paid) render is kept whatever happens next
            log.exception("could not order what follows step %s", step_id)
        batches.touch(session, batch)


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
    elif step.retryable and step.attempts < settings.max_attempts:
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
    """Steps that say "queued" or "running" while the queue has no such job.

    Should never find any; it covers a database that went away at the wrong moment.
    """
    with session_scope() as session:
        cutoff = sa.func.now() - sa.text("interval '2 minutes'")
        steps = session.scalars(
            sa.select(Step).where(
                Step.status.in_((QUEUED, RUNNING)), sa.func.coalesce(Step.started_at, Step.queued_at) < cutoff
            )
        ).all()
        live = queue.live_ids(session, [queue.workflow_id(s) for s in steps])
        for step in steps:
            if queue.workflow_id(step) not in live:
                batch = batches.lock(session, step.batch_id)
                if batch is not None and batch.status != CANCELLED:
                    log.warning("step %s was lost by the queue, queued again", step.id)
                    batches.requeue(session, batch, step)
