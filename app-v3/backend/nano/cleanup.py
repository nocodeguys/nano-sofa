"""The nightly clean-up: old files go, the history in the database stays.

    python -m nano.cleanup --dry-run    say what would go
    python -m nano.cleanup              do it now

What stays until its batch is deleted: originals, accepted photos and photos
nobody has judged. What goes when its batch was left alone for
KEEP_INTERMEDIATE_DAYS: masks, middle steps, rejected and replaced photos.
Catalogue tests go after KEEP_TEST_DAYS. A batch with a step that still waits,
also a paused one, is not touched at all.
"""

from __future__ import annotations

import logging
import sys
import time
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import timedelta
from pathlib import Path
from typing import Any

import sqlalchemy as sa
from sqlalchemy.orm import Session, selectinload

from nano import batches, storage
from nano.db import session_scope
from nano.jobs import housekeeping, queue
from nano.jobs.runner import output_names
from nano.models import (
    DONE,
    REJECTED,
    STEP_OPEN,
    AppState,
    Batch,
    Item,
    LoginAttempt,
    LoginSession,
    Step,
    StoredFile,
    Upload,
    now,
)
from nano.settings import get_settings

log = logging.getLogger("nano.cleanup")

TEST_KIND = "catalogue-test"
# The engine saves a PNG copy of every photo it gets; it needs it for one call only.
ENGINE_TEMP_S = 2 * 3600
TEMP_S = 86400


@dataclass
class Report:
    """What went (or would go): how many files, how big, and why."""

    dry_run: bool = False
    files: Counter[str] = field(default_factory=Counter)
    bytes: int = 0
    names: list[tuple[str, str, int]] = field(default_factory=list)

    def add(self, reason: str, name: str, size: int) -> None:
        self.files[reason] += 1
        self.bytes += size
        if self.dry_run:
            self.names.append((reason, name, size))


# -- photos of batches -------------------------------------------------------------
def middle_steps(steps: Iterable[Step]) -> set[str]:
    """Steps of one photo whose result was only the input of a later step (the mask,
    the background before the filling)."""
    current = [s for s in steps if s.status == DONE and not s.superseded]
    used = {f["output"] for s in current for f in s.files if f.get("output")}
    return {s.id for s in current if used & _names_of(s)}


def _names_of(step: Step) -> set[str]:
    names = output_names(step.result or {})
    refs = {str(v) for k, v in (step.result or {}).items() if k in ("image_ref", "mask_ref") and v}
    return names | refs


def _reason(batch: Batch, item: Item, step: Step, file: StoredFile, middle: set[str]) -> str:
    """Why this file may go, or "" when it stays."""
    if batch.kind == TEST_KIND:
        return "catalogue tests"
    if step.superseded:
        return "photos made again"
    if item.verdict == REJECTED:
        return "rejected photos"
    if file.role in ("mask", "raw") or step.id in middle:
        return "masks and middle steps"
    return ""


def _open_outputs(session: Session) -> set[str]:
    """Renders that a step anywhere is still waiting to use."""
    rows = session.scalars(sa.select(Step.files).where(Step.status.in_(STEP_OPEN)))
    return {f["output"] for files in rows for f in files if f.get("output")}


def _old_batches(session: Session) -> list[str]:
    """Batches left alone long enough that still have files."""
    settings = get_settings()
    old = now() - timedelta(days=settings.keep_intermediate_days)
    old_test = now() - timedelta(days=settings.keep_test_days)
    has_files = sa.select(StoredFile.name).join(Step, Step.id == StoredFile.step_id)
    has_files = has_files.where(Step.batch_id == Batch.id, StoredFile.deleted_at.is_(None))
    waits = sa.select(Step.id).where(Step.batch_id == Batch.id, Step.status.in_(STEP_OPEN))
    alone = sa.or_(Batch.updated_at < old, sa.and_(Batch.kind == TEST_KIND, Batch.updated_at < old_test))
    return list(session.scalars(sa.select(Batch.id).where(alone, has_files.exists(), ~waits.exists())))


def _clean_batch(session: Session, batch_id: str, report: Report) -> None:
    if not report.dry_run and batches.lock(session, batch_id) is None:
        return
    batch = session.scalar(
        sa.select(Batch).where(Batch.id == batch_id).options(selectinload(Batch.items).selectinload(Item.steps))
    )
    # Looked at again with the batch locked: somebody may have resumed it just now.
    if batch is None or any(s.status in STEP_OPEN for i in batch.items for s in i.steps):
        return
    needed = _open_outputs(session)
    query = sa.select(StoredFile).join(Step, Step.id == StoredFile.step_id)
    files: dict[str, list[StoredFile]] = {}
    for file in session.scalars(query.where(Step.batch_id == batch_id, StoredFile.deleted_at.is_(None))):
        files.setdefault(str(file.step_id), []).append(file)
    for item in batch.items:
        middle = middle_steps(item.steps)
        for step in item.steps:
            for file in files.get(step.id, []):
                reason = _reason(batch, item, step, file, middle)
                if reason and file.name not in needed:
                    _remove(file, reason, report)


def _remove(file: StoredFile, reason: str, report: Report) -> None:
    report.add(reason, file.name, file.bytes)
    if not report.dry_run:
        housekeeping.remove_output(file.name)
        file.deleted_at = now()  # the row stays: the history knows there was a photo


# -- files nobody knows --------------------------------------------------------------
def _clean_lost_files(session: Session, report: Report) -> None:
    """Files in the outputs folder without a row in the database, and rows whose
    step was deleted while another photo still needed them."""
    keep = get_settings().keep_intermediate_days * 86400
    needed = _open_outputs(session)
    known: dict[str, StoredFile] = {f.name: f for f in session.scalars(sa.select(StoredFile))}
    for path in _files(get_settings().outputs_dir):
        file = known.get(path.name)
        if path.name in needed or (file is not None and file.deleted_at is None):
            continue
        age, size = _age_and_size(path)
        if age > (TEMP_S if path.name.startswith(".") else keep):
            report.add("files the database does not know", path.name, size)
            if not report.dry_run:
                housekeeping.remove_output(path.name)
    cutoff = now() - timedelta(days=get_settings().keep_intermediate_days)
    for file in known.values():
        if file.step_id or file.deleted_at or file.created_at > cutoff or file.name in needed:
            continue
        if not session.scalar(sa.select(Step.id).where(Step.files.contains([{"output": file.name}])).limit(1)):
            _remove(file, "files of deleted batches", report)


def _files(folder: Path) -> list[Path]:
    return [p for p in folder.iterdir() if p.is_file()] if folder.is_dir() else []


def _age_and_size(path: Path) -> tuple[float, int]:
    try:
        stat = path.stat()
    except FileNotFoundError:
        return 0.0, 0
    return time.time() - stat.st_mtime, stat.st_size


def remove_engine_temp() -> None:
    """Every hour: a big batch leaves gigabytes of these copies in one day."""
    for path in _files(get_settings().outputs_dir / "v2-uploads"):
        if _age_and_size(path)[0] > ENGINE_TEMP_S:
            path.unlink(missing_ok=True)


# -- uploads ---------------------------------------------------------------------------
def _clean_uploads(session: Session, report: Report) -> None:
    settings = get_settings()
    cutoff = now() - timedelta(days=settings.keep_intermediate_days)
    old = {u.id: u for u in session.scalars(sa.select(Upload).where(Upload.created_at < cutoff))}
    unused = set(old) - housekeeping.used_uploads(session) if old else set()
    for upload_id in unused:
        report.add("uploaded photos nobody used", old[upload_id].name, old[upload_id].bytes)
    if unused and not report.dry_run:
        housekeeping.delete_uploads(session, unused)
        session.flush()
    known = set(session.scalars(sa.select(Upload.path)))
    for folder in [p for p in settings.uploads_dir.iterdir() if p.is_dir()] if settings.uploads_dir.is_dir() else []:
        for path in _files(folder):
            age, size = _age_and_size(path)
            if f"{folder.name}/{path.name}" not in known and age > settings.keep_intermediate_days * 86400:
                report.add("uploaded photos nobody used", path.name, size)
                if not report.dry_run:
                    path.unlink(missing_ok=True)


def _clean_logins(session: Session) -> None:
    session.execute(sa.delete(LoginSession).where(LoginSession.expires_at < now()))
    session.execute(sa.delete(LoginAttempt).where(LoginAttempt.at < now() - timedelta(days=1)))


# -- all together ------------------------------------------------------------------------
def run(dry_run: bool = False) -> Report:
    report = Report(dry_run=dry_run)
    with session_scope() as session:
        old = _old_batches(session)
    for batch_id in old:  # one short transaction each: pages and renders never wait long
        with session_scope() as session:
            _clean_batch(session, batch_id, report)
    for part in (_clean_lost_files, _clean_uploads):
        with session_scope() as session:
            part(session, report)
    if not dry_run:
        with session_scope() as session:
            _clean_logins(session)
        queue.forget_finished(get_settings().keep_intermediate_days)
        remove_engine_temp()
    return report


def nightly() -> None:
    """The chore of the worker. Leaves a note for the account page."""
    note: dict[str, Any] = {"ok": True, "error": ""}
    try:
        report = run()
        note |= {"files": sum(report.files.values()), "bytes": report.bytes, "reasons": dict(report.files)}
        log.info("clean-up: %s files, %.1f MB", note["files"], report.bytes / 1e6)
    except Exception as exc:
        log.exception("clean-up failed")
        note = {"ok": False, "error": str(exc)[:500]}
    with session_scope() as session:
        session.merge(AppState(key="nightly", value={**note, "at": now().isoformat()}, updated_at=now()))


def main() -> None:
    from nano.as_user import drop_root

    logging.basicConfig(level="WARNING")
    drop_root()
    storage.make_folders()
    dry_run = "--dry-run" in sys.argv
    report = run(dry_run)
    for reason, name, size in sorted(report.names):
        print(f"{size / 1e6:8.2f} MB  {name}  ({reason})")
    word = "would be removed" if dry_run else "removed"
    for reason, count in report.files.most_common():
        print(f"{count} x {reason}")
    print(f"{sum(report.files.values())} files, {report.bytes / 1e6:.1f} MB {word}.")


if __name__ == "__main__":
    main()
