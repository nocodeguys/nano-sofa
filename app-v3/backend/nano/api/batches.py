"""Batches and single renders: order them, watch them, pause, redo, download."""

from __future__ import annotations

import io
import zipfile
from collections.abc import Iterator
from pathlib import Path
from typing import Annotated, Any
from urllib.parse import quote

import sqlalchemy as sa
from fastapi import APIRouter, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import selectinload

from nano import batches, catalogue, kinds, storage
from nano.api.deps import CurrentUser, Db, admin_user, problem
from nano.api.schemas import BatchOut, BatchSummary, BatchUnchanged, Verdict, batch_out, result_image, user_name
from nano.api.uploads import safe_filename
from nano.jobs import housekeeping
from nano.models import CANCELLED, DONE, Batch, Item, Step
from nano.settings import get_settings

router = APIRouter(prefix="/api", tags=["batches"])


class FileRef(BaseModel):
    """A picture for one form field: an upload id, or the name of an earlier render."""

    field: str
    upload: str | None = None
    output: str | None = None


class JobItemIn(BaseModel):
    action: str
    fields: dict[str, str] = Field(default_factory=dict)
    files: list[FileRef] = Field(default_factory=list)
    name: str = ""
    upload_id: str | None = Field(None, description="the photo to show beside the result")
    params: dict[str, Any] = Field(default_factory=dict, description="free notes of the page, returned as they are")
    key: str = "render"


class JobIn(BaseModel):
    kind: str = Field(max_length=24)
    title: str = ""
    settings: dict[str, Any] = Field(default_factory=dict)
    items: list[JobItemIn] = Field(min_length=1)
    client_token: str | None = Field(
        None, max_length=64, description="random per click; a repeat returns the same batch"
    )
    use_draft: bool = Field(False, description="render with the unpublished catalogue draft")


class ItemsIn(BaseModel):
    item_ids: list[str] | None = Field(None, description="empty = all")


class BatchPatch(BaseModel):
    title: str | None = None
    settings: dict[str, Any] | None = Field(None, description="merged into the present settings, key by key")


class ItemPatch(BaseModel):
    verdict: Verdict | None = None
    name: str | None = None
    params: dict[str, Any] | None = Field(None, description="merged into the present params, key by key")


def load_batch(db: Db, batch_id: str) -> Batch:
    """With everything ``batch_out`` needs, in four queries."""
    db.flush()
    batch = db.scalar(
        sa.select(Batch)
        .where(Batch.id == batch_id)
        .options(
            selectinload(Batch.items).selectinload(Item.steps),
            selectinload(Batch.items).selectinload(Item.upload),
            selectinload(Batch.user),
        )
        .execution_options(populate_existing=True)
    )
    if batch is None:
        raise problem(404, "Nie ma takiej partii — mogła zostać usunięta.", "NOT_FOUND")
    return batch


def locked_batch(db: Db, batch_id: str) -> Batch:
    batch = batches.lock(db, batch_id)
    if batch is None:
        raise problem(404, "Nie ma takiej partii — mogła zostać usunięta.", "NOT_FOUND")
    return batch


def spec_of(entry: JobItemIn) -> batches.StepSpec:
    files = [f.model_dump(exclude_none=True) for f in entry.files]
    if any(("upload" in f) == ("output" in f) for f in files):
        raise problem(400, "Nieprawidłowe zdjęcie w zleceniu.", "BAD_FILE_REF")
    return batches.StepSpec(action=entry.action, fields=dict(entry.fields), files=files, key=entry.key)


@router.post("/jobs", status_code=201)
def create_job(body: JobIn, user: CurrentUser, db: Db) -> BatchOut:
    """Order one or more renders. Returns at once; watch ``GET /api/batches/{id}``."""
    if body.client_token:
        known = batches.already_ordered(db, body.client_token)
        if known:
            return batch_out(load_batch(db, known))
    if len(body.items) > get_settings().max_batch_photos:
        raise problem(400, f"Limit to {get_settings().max_batch_photos} zdjęć w jednej partii.", "TOO_MANY_ITEMS")
    version_id = None
    if body.use_draft:
        admin_user(user)
        draft = catalogue.draft(db)
        if draft is None:
            raise problem(409, "Nie ma szkicu katalogu do sprawdzenia.", "NO_DRAFT")
        version_id = catalogue.freeze_for_test(db, draft, user).id
    batch = batches.create(
        db,
        kind=body.kind,
        user=user,
        title=body.title,
        settings=body.settings,
        client_token=body.client_token,
        catalogue_version_id=version_id,
    )
    for entry in body.items:
        item = batches.add_item(db, batch, name=entry.name, upload_id=entry.upload_id, params=entry.params)
        batches.add_step(db, batch, item, spec_of(entry), user=user)
    return batch_out(load_batch(db, batch.id))


@router.get("/batches")
def list_batches(
    user: CurrentUser,
    db: Db,
    kind: Annotated[list[str] | None, Query()] = None,
    mine: bool = False,
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[BatchSummary]:
    """Newest first. Photos brought from the old site are only in the history."""
    query = (
        sa.select(Batch)
        .where(~Batch.settings.has_key("imported"))
        .options(selectinload(Batch.user))
        .order_by(Batch.created_at.desc(), Batch.id)
    )
    if kind:
        query = query.where(Batch.kind.in_(kind))
    if mine:
        query = query.where(Batch.user_id == user.id)
    rows = db.scalars(query.limit(limit).offset(offset)).all()
    return summaries(db, list(rows))


def summaries(db: Db, rows: list[Batch]) -> list[BatchSummary]:
    ids = [b.id for b in rows]
    counts: dict[str, dict[str, int]] = {i: {} for i in ids}
    cost: dict[str, float] = dict.fromkeys(ids, 0.0)
    group = sa.select(Step.batch_id, Step.status, Step.superseded, sa.func.count(), sa.func.sum(Step.cost))
    for batch_id, status, superseded, count, money in db.execute(
        group.where(Step.batch_id.in_(ids)).group_by(Step.batch_id, Step.status, Step.superseded)
    ):
        cost[batch_id] += float(money or 0)
        if not superseded:
            counts[batch_id][status] = counts[batch_id].get(status, 0) + count
    items = {
        batch_id: (total, accepted, first)
        for batch_id, total, accepted, first in db.execute(
            sa.select(
                Item.batch_id,
                sa.func.count(),
                sa.func.count().filter(Item.verdict == "accepted"),
                sa.func.min(Item.upload_id),
            )
            .where(Item.batch_id.in_(ids))
            .group_by(Item.batch_id)
        )
    }
    pictures = {
        s.batch_id: result_image(s)
        for s in db.scalars(
            sa.select(Step)
            .where(Step.batch_id.in_(ids), Step.status == DONE, Step.result.has_key("image_url"))
            .distinct(Step.batch_id)
            .order_by(Step.batch_id, Step.finished_at.desc())
        )
    }
    result = []
    for batch in rows:
        total, accepted, first = items.get(batch.id, (0, 0, None))
        result.append(
            BatchSummary(
                id=batch.id,
                kind=batch.kind,
                title=batch.title,
                status=batch.status,
                pause_code=batch.pause_code,
                pause_reason=batch.pause_reason,
                version=batch.version,
                catalogue_version_id=batch.catalogue_version_id,
                user_name=user_name(batch.user),
                created_at=batch.created_at,
                updated_at=batch.updated_at,
                item_count=total,
                accepted_count=accepted,
                step_counts=counts[batch.id],
                cost=round(cost[batch.id], 6),
                preview_url=pictures.get(batch.id) or (f"/api/uploads/{first}/file" if first else None),
            )
        )
    return result


@router.get("/batches/{batch_id}")
def get_batch(batch_id: str, db: Db, since: int | None = None) -> BatchOut | BatchUnchanged:
    """Pages ask with ``since`` = the version they show; most answers are then tiny."""
    if since is not None:
        version = db.scalar(sa.select(Batch.version).where(Batch.id == batch_id))
        if version is not None and version <= since:
            return BatchUnchanged(version=version)
    return batch_out(load_batch(db, batch_id))


@router.patch("/batches/{batch_id}")
def patch_batch(batch_id: str, body: BatchPatch, db: Db) -> BatchOut:
    batch = locked_batch(db, batch_id)
    if body.title is not None:
        batch.title = body.title[:200]
    if body.settings is not None:
        batch.settings = {**batch.settings, **body.settings}
    batches.touch(db, batch)
    return batch_out(load_batch(db, batch_id))


@router.post("/batches/{batch_id}/pause")
def pause_batch(batch_id: str, db: Db) -> BatchOut:
    batches.pause(db, locked_batch(db, batch_id))
    return batch_out(load_batch(db, batch_id))


@router.post("/batches/{batch_id}/resume")
def resume_batch(batch_id: str, db: Db) -> BatchOut:
    batches.resume(db, locked_batch(db, batch_id))
    return batch_out(load_batch(db, batch_id))


@router.post("/batches/{batch_id}/cancel")
def cancel_batch(batch_id: str, db: Db) -> BatchOut:
    batches.cancel(db, locked_batch(db, batch_id))
    return batch_out(load_batch(db, batch_id))


@router.post("/batches/{batch_id}/retry")
def retry_batch(batch_id: str, body: ItemsIn, db: Db) -> BatchOut:
    """Try the failed renders again (all of them, or only these photos)."""
    batches.retry_failed(db, locked_batch(db, batch_id), body.item_ids)
    return batch_out(load_batch(db, batch_id))


@router.delete("/batches/{batch_id}", status_code=204)
def delete_batch(batch_id: str, db: Db) -> None:
    """The batch with its photos and renders. There is no undo."""
    batch = locked_batch(db, batch_id)
    batches.cancel(db, batch)
    housekeeping.delete_batch(db, batch)


def _locked_item(db: Db, batch_id: str, item_id: str) -> tuple[Batch, Item]:
    batch = locked_batch(db, batch_id)
    item = db.get(Item, item_id)
    if item is None or item.batch_id != batch.id:
        raise problem(404, "Tego zdjęcia już nie ma w partii.", "NOT_FOUND")
    return batch, item


@router.post("/batches/{batch_id}/items", status_code=201)
def add_job_item(batch_id: str, body: JobItemIn, user: CurrentUser, db: Db) -> BatchOut:
    """One more render in an existing batch (e.g. another colour in a series)."""
    batch = locked_batch(db, batch_id)
    if batch.status == CANCELLED:
        raise problem(409, "Ta partia została anulowana.", "CANCELLED")
    if len(batch.items) >= get_settings().max_batch_photos:
        raise problem(400, f"Limit to {get_settings().max_batch_photos} zdjęć w jednej partii.", "TOO_MANY_ITEMS")
    item = batches.add_item(db, batch, name=body.name, upload_id=body.upload_id, params=body.params)
    batches.add_step(db, batch, item, spec_of(body), user=user)
    return batch_out(load_batch(db, batch_id))


@router.patch("/batches/{batch_id}/items/{item_id}")
def patch_item(batch_id: str, item_id: str, body: ItemPatch, db: Db) -> BatchOut:
    batch, item = _locked_item(db, batch_id, item_id)
    if body.verdict is not None:
        item.verdict = body.verdict
    if body.name is not None:
        item.name = body.name[:300]
    if body.params is not None:
        item.params = {**item.params, **body.params}
    batches.touch(db, batch)
    return batch_out(load_batch(db, batch_id))


@router.delete("/batches/{batch_id}/items/{item_id}")
def delete_item(batch_id: str, item_id: str, db: Db) -> BatchOut:
    batch, item = _locked_item(db, batch_id, item_id)
    kinds.before_delete(db, batch, item)
    housekeeping.delete_item(db, item)
    batches.touch(db, batch)
    return batch_out(load_batch(db, batch_id))


@router.post("/batches/{batch_id}/items/{item_id}/steps", status_code=201)
def redo_item(batch_id: str, item_id: str, body: JobItemIn, user: CurrentUser, db: Db) -> BatchOut:
    """Render this photo again. The former result stays in the history."""
    batch, item = _locked_item(db, batch_id, item_id)
    batches.add_step(db, batch, item, spec_of(body), user=user)
    return batch_out(load_batch(db, batch_id))


class ZipEntry(BaseModel):
    output: str
    name: str = ""


class ZipIn(BaseModel):
    files: list[ZipEntry] = Field(min_length=1, max_length=400)
    name: str = "nano-sofa"


@router.post("/outputs-zip", response_class=StreamingResponse)
def download_zip(body: ZipIn) -> StreamingResponse:
    """These renders as one ZIP, under the given names."""
    chosen: list[tuple[Path, str]] = []
    taken: set[str] = set()
    for entry in body.files:
        path = storage.output_path(entry.output)
        if path is None:
            continue
        stem = safe_filename(entry.name or path.stem)
        if stem.lower().endswith((".jpg", ".jpeg", ".png", ".webp", ".mp4")):
            stem = stem.rsplit(".", 1)[0]
        name, number = f"{stem}{path.suffix}", 2
        while name.lower() in taken:
            name, number = f"{stem}-{number}{path.suffix}", number + 1
        taken.add(name.lower())
        chosen.append((path, name))
    if not chosen:
        raise problem(404, "Tych plików nie ma już na serwerze.", "NOT_FOUND")
    title = quote(f"{safe_filename(body.name)}.zip")
    headers = {"Content-Disposition": f"attachment; filename=\"nano-sofa.zip\"; filename*=UTF-8''{title}"}
    return StreamingResponse(_zip(chosen), media_type="application/zip", headers=headers)


class _Pipe(io.RawIOBase):
    """Collects what ``zipfile`` writes, so the ZIP is sent while it is being made."""

    def __init__(self) -> None:
        self.parts: list[bytes] = []

    def writable(self) -> bool:
        return True

    def write(self, data: Any) -> int:
        self.parts.append(bytes(data))
        return len(data)

    def take(self) -> bytes:
        data, self.parts = b"".join(self.parts), []
        return data


def _zip(files: list[tuple[Path, str]]) -> Iterator[bytes]:
    pipe = _Pipe()
    with zipfile.ZipFile(pipe, "w", zipfile.ZIP_STORED) as archive:
        for path, name in files:
            with path.open("rb") as source, archive.open(zipfile.ZipInfo.from_file(path, name), "w") as target:
                while chunk := source.read(1 << 20):
                    target.write(chunk)
                    yield pipe.take()
            yield pipe.take()
    yield pipe.take()
