"""Studio and Lab: colour sets, and the finished pictures to look at or work on."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any

import sqlalchemy as sa
from fastapi import APIRouter, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import contains_eager

from nano import batches
from nano.api.batches import JobItemIn, load_batch, spec_of
from nano.api.deps import CurrentUser, Db, problem
from nano.api.schemas import BatchOut, batch_out
from nano.kinds import colour_set
from nano.models import DONE, Batch, Step

router = APIRouter(prefix="/api", tags=["studio"])


class NextColourIn(JobItemIn):
    from_first: str = Field(max_length=40, description="the form field that gets the picture of the first colour")


class ColourSetIn(BaseModel):
    kind: str = Field(max_length=24)
    title: str = ""
    settings: dict[str, Any] = Field(default_factory=dict)
    first: JobItemIn
    others: list[NextColourIn] = Field(min_length=1, max_length=7)
    client_token: str | None = Field(None, max_length=64)


@router.post("/colour-sets", status_code=201)
def create_colour_set(body: ColourSetIn, user: CurrentUser, db: Db) -> BatchOut:
    """Render the first colour now and the others from its picture, also with the page closed."""
    if body.kind not in colour_set.KINDS:
        raise problem(400, "Nieznany rodzaj zestawu.", "BAD_KIND")
    if body.client_token:
        known = db.scalar(sa.select(Batch.id).where(Batch.client_token == body.client_token))
        if known:
            return batch_out(load_batch(db, known))
    batch = batches.create(
        db, kind=body.kind, user=user, title=body.title, settings=body.settings, client_token=body.client_token
    )
    lead = body.first
    item = batches.add_item(db, batch, name=lead.name, upload_id=lead.upload_id, params=lead.params)
    batches.add_step(db, batch, item, spec_of(lead), user=user)
    for entry in body.others:
        spec = spec_of(entry)
        batches.check_spec(db, spec)  # a mistake is told now, not when the first colour is ready
        params = {**entry.params, "order": colour_set.waiting_order(spec, entry.from_first)}
        batches.add_item(db, batch, name=entry.name, upload_id=entry.upload_id, params=params)
    return batch_out(load_batch(db, batch.id))


class FinishedPicture(BaseModel):
    """One finished render. ``source`` is the file to order further work on."""

    step_id: str
    item_id: str
    batch_id: str
    kind: str
    name: str
    params: dict[str, Any]
    image_url: str
    source: str
    finished_at: datetime | None


NOT_A_PHOTO = ("scene.mask", "scene.background", "retusz.mask")


@router.get("/pictures")
def list_pictures(
    user: CurrentUser,
    db: Db,
    kind: Annotated[list[str] | None, Query()] = None,
    mine: bool = False,
    limit: Annotated[int, Query(ge=1, le=100)] = 60,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[FinishedPicture]:
    """Finished pictures of all batches, newest first."""
    query = (
        sa.select(Step)
        .join(Step.batch)
        .join(Step.item)
        .options(contains_eager(Step.batch), contains_eager(Step.item))
        .where(Step.status == DONE, Step.superseded.is_(False), Step.action.not_in(NOT_A_PHOTO))
        .where(Step.result.has_key("image_url"))
        .order_by(Step.finished_at.desc(), Step.id)
    )
    if kind:
        query = query.where(Batch.kind.in_(kind))
    if mine:
        query = query.where(Batch.user_id == user.id)
    result = []
    for step in db.scalars(query.limit(limit).offset(offset)):
        url = str((step.result or {})["image_url"])
        result.append(
            FinishedPicture(
                step_id=step.id,
                item_id=step.item_id,
                batch_id=step.batch_id,
                kind=step.batch.kind,
                name=step.item.name,
                params={k: v for k, v in step.item.params.items() if k != "order"},
                image_url=url,
                source=colour_set.lossless(url),
                finished_at=step.finished_at,
            )
        )
    return result
