"""Meli Tła: photos into a batch, the three steps, and the finished pictures.

Pausing, verdicts, renaming and deleting are the same for every batch: ``api/batches.py``.
"""

from __future__ import annotations

from typing import Any, Literal

import sqlalchemy as sa
from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from nano import batches
from nano.api.batches import ZipEntry, ZipIn, download_zip, load_batch
from nano.api.deps import CurrentUser, Db, problem
from nano.api.schemas import BatchOut, batch_out
from nano.kinds import scene_actions
from nano.kinds.meli_scene import STAGES, LeftOut, Plan, Stage, result
from nano.kinds.scene_place import SceneBed, ScenePlace
from nano.kinds.scene_settings import SceneSettings
from nano.models import ACCEPTED, Batch, Item, Upload
from nano.settings import get_settings

KIND = "meli-scene"
router = APIRouter(prefix="/api/meli-scene", tags=["meli-scene"])


class ScenePhotoIn(BaseModel):
    upload_id: str
    name: str = ""


class SceneIn(BaseModel):
    """The first photo opens the batch; the rest follow one by one."""

    title: str = ""
    settings: dict[str, Any] = Field(default_factory=dict)
    client_token: str = Field(max_length=64, description="random per folder; a repeat finds the same batch")
    photo: ScenePhotoIn


class SceneRunIn(BaseModel):
    stage: Stage
    item_ids: list[str] | None = Field(None, description="exactly these photos, also when they are done")
    only_missing: bool = Field(True, description="false = all photos again")
    limit: int | None = Field(None, ge=1)


class SceneStage(BaseModel):
    """Photo ids: ``todo`` = what "do the rest" takes, ``ready`` = what "all again" takes."""

    todo: list[str]
    outdated: list[str] = Field(description="done, but with other settings than the batch has now")
    ready: list[str]
    left_out: dict[LeftOut, int]


class ScenePlan(BaseModel):
    version: int
    settings: SceneSettings
    mask: SceneStage
    background: SceneStage
    fill: SceneStage
    place: ScenePlace | None = Field(description="where the beds of this batch stand now")
    beds: dict[str, SceneBed] = Field(description="photo id → its bed, for the sliders")
    pattern_status: Literal["", "working", "done", "failed"]
    pattern_error: str


def _open(db: Db, batch_id: str, *, lock: bool = True) -> Batch:
    if lock:
        batches.lock(db, batch_id)
    batch = load_batch(db, batch_id)
    if batch.kind != KIND:
        raise problem(404, "Nie ma takiej partii — mogła zostać usunięta.", "NOT_FOUND")
    return batch


def _item(batch: Batch, item_id: str) -> Item:
    item = next((i for i in batch.items if i.id == item_id), None)
    if item is None:
        raise problem(404, "Tego zdjęcia już nie ma w partii.", "NOT_FOUND")
    return item


def _upload(db: Db, upload_id: str) -> Upload:
    upload = db.get(Upload, upload_id)
    if upload is None:
        raise problem(404, "Tego zdjęcia już nie ma na serwerze. Wgraj je ponownie.", "NOT_FOUND")
    return upload


@router.post("", status_code=201)
def create_scene(body: SceneIn, user: CurrentUser, db: Db) -> BatchOut:
    upload = _upload(db, body.photo.upload_id)
    known = db.scalar(sa.select(Batch.id).where(Batch.client_token == body.client_token))
    if known:
        batch = _open(db, known)
    else:
        batch = batches.create(
            db,
            kind=KIND,
            user=user,
            title=body.title,
            settings=SceneSettings.of(body.settings).model_dump(),
            client_token=body.client_token,
        )
    scene_actions.add_photo(db, batch, upload, body.photo.name)
    return batch_out(load_batch(db, batch.id))


@router.post("/{batch_id}/photos", status_code=201)
def add_scene_photo(batch_id: str, body: ScenePhotoIn, db: Db) -> BatchOut:
    """A photo that is already in the batch is not added twice."""
    batch = _open(db, batch_id)
    limit = get_settings().max_batch_photos
    if len(batch.items) >= limit and all(i.upload_id != body.upload_id for i in batch.items):
        raise problem(400, f"Limit to {limit} zdjęć w jednej partii.", "TOO_MANY_ITEMS")
    scene_actions.add_photo(db, batch, _upload(db, body.upload_id), body.name)
    return batch_out(load_batch(db, batch_id))


@router.get("/{batch_id}/plan")
def scene_plan(batch_id: str, db: Db) -> ScenePlan:
    """What each step would take now. The page shows it before anything is paid for."""
    batch = _open(db, batch_id, lock=False)
    plan = Plan(db, batch)

    def stage(name: Stage) -> SceneStage:
        found = plan.stage(name)
        return SceneStage(
            todo=[i.id for i in found.todo],
            outdated=[i.id for i in found.outdated],
            ready=[i.id for i in found.ready],
            left_out=dict(found.left_out),
        )

    return ScenePlan(
        version=batch.version,
        settings=plan.settings,
        mask=stage("mask"),
        background=stage("background"),
        fill=stage("fill"),
        place=plan.place,
        beds=plan.beds,
        pattern_status=plan.pattern_status,
        pattern_error=plan.pattern_error,
    )


@router.post("/{batch_id}/run")
def run_stage(batch_id: str, body: SceneRunIn, user: CurrentUser, db: Db) -> BatchOut:
    batch = _open(db, batch_id)
    scene_actions.run(
        db,
        batch,
        body.stage,
        user=user,
        item_ids=body.item_ids,
        only_missing=body.only_missing,
        limit=body.limit,
    )
    return batch_out(load_batch(db, batch_id))


@router.post("/{batch_id}/pattern")
def read_pattern(batch_id: str, user: CurrentUser, db: Db) -> BatchOut:
    """ScenePlace the beds like on the batch's pattern photo."""
    scene_actions.read_pattern(db, _open(db, batch_id), user=user)
    return batch_out(load_batch(db, batch_id))


@router.post("/{batch_id}/stop")
def stop_scene(batch_id: str, db: Db) -> BatchOut:
    """Drop what waits; the batch stays open and earlier results come back."""
    scene_actions.stop(db, _open(db, batch_id))
    return batch_out(load_batch(db, batch_id))


@router.post("/{batch_id}/items/{item_id}/mask")
def own_mask(batch_id: str, item_id: str, body: ScenePhotoIn, user: CurrentUser, db: Db) -> BatchOut:
    """Use this uploaded picture as the photo's mask (the bed white, the rest black)."""
    batch = _open(db, batch_id)
    scene_actions.set_own_mask(db, batch, _item(batch, item_id), _upload(db, body.upload_id), user=user)
    return batch_out(load_batch(db, batch_id))


@router.post("/{batch_id}/items/{item_id}/restore")
def restore_item(batch_id: str, item_id: str, db: Db) -> BatchOut:
    """After a redo that failed: show the previous result again."""
    batch = _open(db, batch_id)
    scene_actions.restore(db, batch, _item(batch, item_id))
    return batch_out(load_batch(db, batch_id))


@router.get("/{batch_id}/zip", response_class=StreamingResponse)
def scene_zip(
    batch_id: str,
    db: Db,
    which: Literal["accepted", "all"] = "accepted",
    stage: Literal["final", "background", "fill"] = "final",
) -> StreamingResponse:
    """``final`` = the filled bed, or the background where nothing was filled."""
    batch = _open(db, batch_id, lock=False)
    stages = [s for s in reversed(STAGES) if s != "mask"] if stage == "final" else [stage]
    files = []
    for item in batch.items:
        if which == "accepted" and item.verdict != ACCEPTED:
            continue
        for name in stages:
            url = str((result(item, name) or {}).get("image_url") or "")
            if url:
                ending = "tlo" if name == "background" else "wypelnienie"
                stem = item.name.rsplit(".", 1)[0]
                files.append(ZipEntry(output=url.rsplit("/", 1)[-1], name=f"{stem}-{ending}.jpg"))
                break
    if not files:
        text = "Nie ma jeszcze zaakceptowanych zdjęć." if which == "accepted" else "Nie ma jeszcze gotowych zdjęć."
        raise problem(404, text, "NOTHING_READY")
    title = batch.title or "meli-tla"
    return download_zip(ZipIn(files=files, name=f"{title}-zaakceptowane" if which == "accepted" else title))
