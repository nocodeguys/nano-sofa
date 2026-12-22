"""Deleting: whole batches on request, old in-between files every night."""

from __future__ import annotations

from typing import Any

import sqlalchemy as sa
from sqlalchemy.orm import Session

from nano import storage
from nano.models import DONE, FAILED, Batch, Item, PastCost, Step, StoredFile, Upload
from nano.settings import get_settings


def remove_output(name: str) -> None:
    (get_settings().outputs_dir / name).unlink(missing_ok=True)
    storage.drop_thumbnails(name)


def _delete_step_files(session: Session, step_ids: list[str]) -> None:
    if not step_ids:
        return
    # A render another photo still builds on (anchor, background …) must stay.
    for file in session.scalars(sa.select(StoredFile).where(StoredFile.step_id.in_(step_ids))).all():
        if not _used_elsewhere(session, file.name, step_ids):
            remove_output(file.name)
            session.delete(file)


def _used_elsewhere(session: Session, output: str, step_ids: list[str]) -> bool:
    query = sa.select(Step.id).where(Step.files.contains([{"output": output}]), Step.id.not_in(step_ids)).limit(1)
    return session.scalar(query) is not None


def _delete_uploads(session: Session, upload_ids: set[str]) -> None:
    """Photos no item and no order uses any more."""
    session.flush()
    for upload_id in upload_ids:
        upload = session.get(Upload, upload_id)
        if upload is None or session.scalar(sa.select(Item.id).where(Item.upload_id == upload_id).limit(1)):
            continue
        if session.scalar(sa.select(Step.id).where(Step.files.contains([{"upload": upload_id}])).limit(1)):
            continue
        # A batch may keep a photo in its settings before (or after) any render uses it.
        in_settings = sa.cast(Batch.settings, sa.Text).contains(f'"{upload_id}"', autoescape=True)
        if session.scalar(sa.select(Batch.id).where(in_settings).limit(1)):
            continue
        same = sa.select(Upload.id).where(Upload.sha256 == upload.sha256, Upload.id != upload_id).limit(1)
        if session.scalar(same) is None:
            storage.upload_path(upload.path).unlink(missing_ok=True)
            storage.drop_thumbnails(upload.sha256)
        session.delete(upload)


def _keep_costs(session: Session, kind: str, steps: list[Step]) -> None:
    session.add_all(
        PastCost(finished_at=s.finished_at, user_id=s.user_id, kind=kind, model=s.model, status=s.status, cost=s.cost)
        for s in steps
        if s.finished_at and s.status in (DONE, FAILED)
    )


def _uploads_of(item: Item) -> set[str]:
    used = {f["upload"] for s in item.steps for f in s.files if f.get("upload")}
    return used | ({item.upload_id} if item.upload_id else set())


def delete_item(session: Session, item: Item) -> None:
    uploads = _uploads_of(item)
    _keep_costs(session, item.batch.kind, item.steps)
    _delete_step_files(session, [s.id for s in item.steps])
    session.delete(item)
    _delete_uploads(session, uploads)


def _uploads_in(settings: Any) -> set[str]:
    """Photos a page keeps in ``Batch.settings``: any object with the upload's address."""
    if isinstance(settings, list):
        return set().union(*map(_uploads_in, settings))
    if not isinstance(settings, dict):
        return set()
    own = {settings["id"]} if str(settings.get("url", "")).startswith("/api/uploads/") else set()
    return own.union(*map(_uploads_in, settings.values()))


def delete_batch(session: Session, batch: Batch) -> None:
    uploads = _uploads_in(batch.settings).union(*(_uploads_of(i) for i in batch.items))
    _keep_costs(session, batch.kind, [s for i in batch.items for s in i.steps])
    _delete_step_files(session, [s.id for i in batch.items for s in i.steps])
    session.delete(batch)
    _delete_uploads(session, uploads)
