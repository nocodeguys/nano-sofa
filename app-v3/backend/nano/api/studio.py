"""Warianty: one photo in many colours, where the first colour leads the others."""

from __future__ import annotations

from typing import Any

import sqlalchemy as sa
from fastapi import APIRouter
from pydantic import BaseModel, Field

from nano import batches
from nano.api.batches import JobItemIn, load_batch, spec_of
from nano.api.deps import CurrentUser, Db, problem
from nano.api.schemas import BatchOut, batch_out
from nano.kinds import colour_set
from nano.models import Batch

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
