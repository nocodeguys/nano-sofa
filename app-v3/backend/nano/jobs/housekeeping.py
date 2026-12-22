"""Deleting what a person asked to delete. The nightly work is in ``nano.cleanup``."""

from __future__ import annotations

import re
from typing import Any

import sqlalchemy as sa
from sqlalchemy.orm import Session

from nano import storage
from nano.models import (
    DONE,
    FAILED,
    AppState,
    Batch,
    CatalogueVersion,
    Item,
    PastCost,
    Step,
    StoredFile,
    Upload,
)
from nano.settings import get_settings

_ANY_ID = "[0-9a-f]{16}"  # what models.new_id makes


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


def used_uploads(session: Session, among: set[str] | None = None) -> set[str]:
    """Upload ids that a photo, an order, a batch setting, a preset or a catalogue
    names. ``among``: look only for these (quicker)."""
    if among is not None and not among:
        return set()
    pattern = "|".join(sorted(among)) if among else _ANY_ID
    ids = sa.select(Item.upload_id).where(Item.upload_id.is_not(None)).distinct()
    used = {str(i) for i in session.scalars(ids.where(Item.upload_id.in_(among)) if among else ids)}
    for column in (Step.files, Step.fields, Batch.settings, Item.params, AppState.value, CatalogueVersion.payload):
        text: Any = sa.cast(column, sa.Text)
        for value in session.scalars(sa.select(text).where(text.regexp_match(pattern))):
            used.update(re.findall(pattern, value))
    return used


def delete_uploads(session: Session, upload_ids: set[str]) -> None:
    """Remove those of these photos that nothing uses any more."""
    session.flush()
    for upload_id in upload_ids - used_uploads(session, upload_ids):
        upload = session.get(Upload, upload_id)
        if upload is None:
            continue
        same = sa.select(Upload.id).where(Upload.sha256 == upload.sha256, Upload.id != upload_id).limit(1)
        if session.scalar(same) is None:
            storage.upload_path(upload.path).unlink(missing_ok=True)
            storage.drop_thumbnails(upload.sha256)
        session.delete(upload)
        session.flush()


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
    delete_uploads(session, uploads)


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
    delete_uploads(session, uploads)
