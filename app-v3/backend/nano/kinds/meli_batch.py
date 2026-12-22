"""Meli Batch: one wood colour on many photos of beds.

Photos join the batch as they arrive, without any step. The renders are ordered
when a person starts the batch: for all photos, for the first few as a trial, or
again for one that came out wrong.
"""

from __future__ import annotations

import sqlalchemy as sa
from sqlalchemy.orm import Session

from nano import batches, catalogue
from nano.models import QUEUED, RUNNING, Batch, Item, Upload, User

KIND = "meli-batch"


def add_photos(session: Session, batch: Batch, upload_ids: list[str]) -> None:
    names = dict(session.execute(sa.select(Upload.id, Upload.name).where(Upload.id.in_(upload_ids))).tuples().all())
    if len(names) != len(set(upload_ids)):
        raise batches.BatchError("Jednego z wgranych zdjęć już nie ma na serwerze. Wgraj je ponownie.")
    for upload_id in upload_ids:
        batches.add_item(session, batch, name=names[upload_id], upload_id=upload_id)
    batches.touch(session, batch)


def _being_made(item: Item) -> bool:
    return any(s.status in (QUEUED, RUNNING) and not s.superseded for s in item.steps)


def start(
    session: Session,
    batch: Batch,
    *,
    fields: dict[str, str],
    samples: list[str],
    item_ids: list[str] | None,
    user: User,
) -> int:
    """Order the recolour of these photos (None = all). Photos already being made are left alone."""
    if not any(item.steps for item in batch.items):  # ordered now, not when the first photo arrived
        batch.catalogue_version_id = catalogue.published(session).id
    count = 0
    for item in batch.items:
        if (item_ids is not None and item.id not in item_ids) or not item.upload_id or _being_made(item):
            continue
        spec = batches.StepSpec(
            action="meli.recolor",
            # the result comes back in the proportions and pixel size of its own photo
            fields={**fields, "match_source": "1"},
            files=[
                {"field": "base", "upload": item.upload_id},
                *({"field": "references", "upload": s} for s in samples),
            ],
        )
        batches.add_step(session, batch, item, spec, user=user)
        item.verdict = ""  # it was about the former picture
        count += 1
    if not count:
        raise batches.BatchError("Te zdjęcia są już w kolejce.")
    return count
