"""Meli Tła: what a person can do with a batch. ``nano.kinds.meli_scene`` plans it.

Every function works inside the caller's transaction, with the batch locked and its
photos and steps loaded.
"""

from __future__ import annotations

import re

import sqlalchemy as sa
from PIL import Image
from sqlalchemy.orm import Session

from nano import batches, storage
from nano.batches import BatchError, StepSpec
from nano.kinds.meli_scene import PATTERN, STAGES, LeftOut, Plan, Stage, current, later, pattern_step, result
from nano.kinds.scene_place import measure
from nano.kinds.scene_settings import SceneSettings
from nano.models import ACTIVE, CANCELLED, DONE, FAILED, PAUSED, QUEUED, Batch, Item, Step, Upload, User, now

KINDS = frozenset({"meli-scene"})
_WHY: dict[LeftOut, str] = {
    "waiting": "To zdjęcie jest już w kolejce — poczekaj, aż się skończy.",
    "no_mask": "Najpierw zaznacz maski łóżek (krok 1).",
    "no_background": "Te zdjęcia nie mają jeszcze gotowego tła (krok 2).",
    "expired": "Pliki z poprzedniego kroku zostały już usunięte z serwera — zrób go ponownie.",
    "own_mask": "Wszystkie maski są wgrane ręcznie.",
}


def run(
    session: Session,
    batch: Batch,
    stage: Stage,
    *,
    user: User,
    item_ids: list[str] | None = None,
    only_missing: bool = True,
    limit: int | None = None,
) -> int:
    """Order one step for many photos, or for exactly these. Returns for how many."""
    plan = Plan(session, batch)
    plan.check(stage)
    if item_ids is not None:
        wanted = set(item_ids)
        reasons = {i.id: plan.obstacle(i, stage, asked=True) for i in batch.items if i.id in wanted}
        items = [i for i in batch.items if i.id in reasons and not reasons[i.id]]
        left_out = [r for r in reasons.values() if r]
    else:
        whole = plan.stage(stage)
        items, left_out = whole.todo if only_missing else whole.ready, list(whole.left_out)
    items = items[:limit]
    if not items:
        raise BatchError(_WHY[left_out[0]] if left_out else "W tym kroku nie ma już nic do zrobienia.")
    if stage == "background" and plan.place and plan.settings.place is None:
        # Photos added later have to match the ones made now.
        batch.settings = {**batch.settings, "place": plan.place.model_dump()}
    if batch.status == CANCELLED:  # stopped on another page; ordering more opens it again
        batch.status = ACTIVE
    orders = [(item, plan.spec(item, stage)) for item in items]
    for item, spec in orders:
        batches.supersede(session, item, list(later(stage)))
        batches.add_step(session, batch, item, spec, user=user)
        item.verdict = ""
    return len(items)


def read_pattern(session: Session, batch: Batch, *, user: User) -> None:
    """Take the bed's place from a photo of one standing in a room (its mask is a paid render)."""
    settings = SceneSettings.of(batch.settings)
    photo = settings.pattern
    if photo is None or not batch.items:
        raise BatchError("Wgraj zdjęcie wzoru: łóżko stojące w pokoju.")
    batch.settings = {**batch.settings, "place": None, "place_from": "pattern"}
    known = pattern_step(batch, photo.id)
    if known is None or known.status in (FAILED, CANCELLED):
        files = [{"field": "image", "upload": photo.id}]
        # Only the place is read from it, so the small size is enough.
        fields = {"size": "1K", **({"model": settings.model} if settings.model else {})}
        spec = StepSpec(action="scene.mask", fields=fields, files=files, key=PATTERN)
        batches.add_step(session, batch, batch.items[0], spec, user=user)
    batches.touch(session, batch)


def before_delete(_session: Session, batch: Batch, item: Item) -> None:
    """The reading of the pattern photo hangs on one of the photos; it is about all of them."""
    others = [i for i in batch.items if i.id != item.id]
    for step in [s for s in item.steps if s.key == PATTERN and others]:
        step.item = others[0]


def set_own_mask(session: Session, batch: Batch, item: Item, upload: Upload, *, user: User) -> None:
    """The person's own mask file instead of a rendered one: a finished step that cost nothing."""
    from studio import nb3_client

    path = storage.upload_path(upload.path)
    with Image.open(path) as image:
        coverage = nb3_client.mask_coverage(nb3_client.binarize_mask(image, image.size))
    if measure((str(path), upload.sha256), upload.width, upload.height) is None:
        raise BatchError("Maska jest pusta — łóżko musi być na niej białe, a reszta czarna.")
    if coverage == 1:
        raise BatchError("Maska obejmuje cały kadr — nie ma tła do zmiany.")
    warning = ""
    if item.upload and abs(upload.width / upload.height * item.upload.height / item.upload.width - 1) > 0.02:
        warning = "Maska ma inne proporcje niż zdjęcie — sprawdź, czy pokrywa łóżko."
    batches.supersede(session, item, list(STAGES))
    answer = {
        "mask_url": f"/api/uploads/{upload.id}/file",
        "mask_upload": upload.id,
        "coverage": round(coverage, 4),
        "warning": warning,
    }
    step = Step(batch_id=batch.id, item_id=item.id, key="mask", action="scene.mask", user_id=user.id)
    step.files = [{"field": "mask", "upload": upload.id}]
    step.status, step.finished_at, step.result = DONE, now(), answer
    session.add(step)
    item.verdict = ""
    batches.touch(session, batch)


def _made_from_current(item: Item, step: Step) -> bool:
    """Is this finished step built on the earlier steps that count now?"""
    if step.key == "mask":
        return True
    room = result(item, "background") if step.key == "fill" else None
    if room is not None:
        return step.fields.get("image_ref") == room.get("image_ref")
    mask = result(item, "mask")
    if mask is None or step.fields.get("image_ref"):
        return False
    if mask.get("mask_upload"):
        return {"field": "mask", "upload": mask["mask_upload"]} in step.files
    return step.fields.get("mask_ref") == mask.get("mask_ref")


def put_back(item: Item) -> bool:
    """After a redo that failed or was stopped: the previous pictures count again."""
    changed = False
    for stage in STAGES:
        step = current(item, stage)
        if step is not None and step.status not in (FAILED, CANCELLED):
            continue
        older = [s for s in item.steps if s.key == stage and s.superseded and s.status == DONE]
        older = [s for s in older if _made_from_current(item, s)]
        if older:
            if step is not None:
                step.superseded = True
            older[-1].superseded = False
            changed = True
    return changed


def restore(session: Session, batch: Batch, item: Item) -> None:
    if not put_back(item):
        raise BatchError("To zdjęcie nie ma wcześniejszej wersji.")
    batches.touch(session, batch)


def stop(session: Session, batch: Batch) -> None:
    """Drop everything that waits. Unlike a cancelled batch, this one stays open for more work."""
    waiting = [i for i in batch.items if any(s.status in (QUEUED, PAUSED) for s in i.steps)]
    batches.cancel(session, batch)
    batch.status = ACTIVE
    for item in waiting:
        put_back(item)
    batches.touch(session, batch)


def _natural(name: str) -> list[str | int]:
    """The order of a folder window: "bed 10" after "bed 2"."""
    return [int(part) if i % 2 else part for i, part in enumerate(re.split(r"(\d+)", name.casefold()))]


def add_photo(session: Session, batch: Batch, upload: Upload, name: str = "") -> None:
    """A photo in its place by name, whatever order the uploads finish in. Safe to repeat."""
    name = name or upload.name
    rows = session.execute(
        sa.select(Item.name, Item.position, Item.upload_id).where(Item.batch_id == batch.id).order_by(Item.position)
    ).all()
    if any(row.upload_id == upload.id for row in rows):
        return
    item = batches.add_item(session, batch, name=name, upload_id=upload.id)
    key = _natural(name)
    after = next((row.position for row in rows if _natural(row.name) > key), None)
    if after is not None:
        session.execute(
            sa.update(Item)
            .where(Item.batch_id == batch.id, Item.position >= after)
            .values(position=Item.position + 1)
            .execution_options(synchronize_session=False)
        )
        session.refresh(item)
        item.position = after
    batches.touch(session, batch)
