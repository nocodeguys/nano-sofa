"""Warianty: one product in many colours that look like one photo session.

The first colour is rendered on its own. Its picture then goes into the order of
every other colour, which waits in ``Item.params["order"]`` until that moment.
The page decides what each colour does with it (``from_first`` = the form field).
"""

from __future__ import annotations

from pathlib import PurePath
from typing import Any

from sqlalchemy.orm import Session

from nano import batches, storage
from nano.models import CANCELLED, Batch, Item, Step, User

KINDS = frozenset({"studio-colours", "lab-colours"})


def waiting_order(spec: batches.StepSpec, from_first: str) -> dict[str, Any]:
    return {"action": spec.action, "fields": spec.fields, "files": spec.files, "from_first": from_first}


def lossless(image_url: str) -> str:
    """The PNG the engine keeps beside every JPG or WEBP it delivers, if it is still there."""
    name = PurePath(image_url).name
    master = str(PurePath(name).with_suffix(".png"))
    return master if storage.output_path(master) else name


def after_step(session: Session, batch: Batch, step: Step) -> None:
    items = batch.items
    if batch.status == CANCELLED or not items or step.item_id != items[0].id:
        return
    picture = lossless(str((step.result or {}).get("image_url") or ""))
    user = session.get(User, step.user_id) if step.user_id else None
    for item in items[1:]:
        order = item.params.get("order")
        if order and not item.steps:  # a first colour made again does not redo the others
            files = [*order["files"], {"field": order["from_first"], "output": picture}]
            spec = batches.StepSpec(action=order["action"], fields=dict(order["fields"]), files=files)
            batches.add_step(session, batch, item, spec, user=user)


def before_delete(_session: Session, batch: Batch, item: Item) -> None:
    waiting = any(i.params.get("order") and not i.steps for i in batch.items[1:])
    if item.id == batch.items[0].id and waiting and batch.status != CANCELLED:
        raise batches.BatchError("Pozostałe kolory czekają na to zdjęcie. Najpierw zatrzymaj zestaw.")
