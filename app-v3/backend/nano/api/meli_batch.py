"""Meli Batch: collect photos, then start. Everything else (pause, verdicts, ZIP …) is in ``batches.py``."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field

from nano import batches
from nano.api.batches import load_batch, locked_batch
from nano.api.deps import CurrentUser, Db, problem
from nano.api.schemas import BatchOut, batch_out
from nano.kinds import meli_batch
from nano.models import CANCELLED, Batch
from nano.settings import get_settings

router = APIRouter(prefix="/api/meli-batch", tags=["meli-batch"])


class PhotosIn(BaseModel):
    upload_ids: list[str] = Field(min_length=1)


class NewMeliBatch(PhotosIn):
    title: str = ""


class StartIn(BaseModel):
    fields: dict[str, str] = Field(description="the /api/meli/recolor fields without the photo: model, colour, …")
    samples: list[str] = Field(default_factory=list, max_length=4, description="uploads showing the wanted finish")
    item_ids: list[str] | None = Field(None, description="empty = all photos")
    title: str | None = None
    settings: dict[str, Any] = Field(default_factory=dict, description="what the page shows when opened again")


def _add(db: Db, batch: Batch, upload_ids: list[str]) -> None:
    limit = get_settings().max_batch_photos
    if len(batch.items) + len(upload_ids) > limit:
        raise problem(400, f"Limit to {limit} zdjęć w jednej partii.", "TOO_MANY_ITEMS")
    meli_batch.add_photos(db, batch, upload_ids)


def _meli_batch(db: Db, batch_id: str) -> Batch:
    batch = locked_batch(db, batch_id)
    if batch.kind != meli_batch.KIND:
        raise problem(404, "Nie ma takiej partii — mogła zostać usunięta.", "NOT_FOUND")
    if batch.status == CANCELLED:
        raise problem(409, "Ta partia została anulowana.", "CANCELLED")
    return batch


@router.post("", status_code=201)
def create(body: NewMeliBatch, user: CurrentUser, db: Db) -> BatchOut:
    """A batch with photos and nothing ordered yet."""
    batch = batches.create(db, kind=meli_batch.KIND, user=user, title=body.title)
    _add(db, batch, body.upload_ids)
    return batch_out(load_batch(db, batch.id))


@router.post("/{batch_id}/photos", status_code=201)
def add_photos(batch_id: str, body: PhotosIn, db: Db) -> BatchOut:
    _add(db, _meli_batch(db, batch_id), body.upload_ids)
    return batch_out(load_batch(db, batch_id))


@router.post("/{batch_id}/start")
def start(batch_id: str, body: StartIn, user: CurrentUser, db: Db) -> BatchOut:
    """Order the renders of all photos, or only of ``item_ids`` (a trial, or one photo again)."""
    _meli_batch(db, batch_id)
    batch = load_batch(db, batch_id)
    if body.title is not None:
        batch.title = body.title[:200]
    batch.settings = {**batch.settings, **body.settings}
    meli_batch.start(db, batch, fields=body.fields, samples=body.samples, item_ids=body.item_ids, user=user)
    return batch_out(load_batch(db, batch_id))
