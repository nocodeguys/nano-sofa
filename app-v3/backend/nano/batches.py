"""What can happen to a batch: created, extended, paused, resumed, cancelled.

Used by the API, the page-specific planners (``nano.kinds``) and the runner. All
functions work inside the caller's transaction.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import sqlalchemy as sa
from sqlalchemy.orm import Session

from nano import catalogue
from nano.engine.actions import ACTIONS, KEY_FIELDS
from nano.jobs import queue
from nano.models import (
    ACTIVE,
    CANCELLED,
    FAILED,
    PAUSED,
    PUBLISHED,
    QUEUED,
    STEP_OPEN,
    Batch,
    CatalogueVersion,
    Item,
    Step,
    Upload,
    User,
    now,
)

# Kinds whose jobs wait in the batch queue (3 at once). Everything else is a
# person waiting at the screen and goes through the separate, faster queue.
BATCH_KINDS = frozenset(
    {"meli-scene", "meli-batch"}
    | {f"{page}-{mode}" for page in ("studio", "lab") for mode in ("frames", "colours", "series")}
)


class BatchError(ValueError):
    """A request that cannot be done; the text is for the user (Polish)."""


@dataclass
class StepSpec:
    """One engine call to make: what ``POST /api/jobs`` and the planners produce."""

    action: str
    fields: dict[str, Any] = field(default_factory=dict)
    files: list[dict[str, str]] = field(default_factory=list)  # {"field", "upload" | "output"}
    key: str = "render"


def lane_of(batch: Batch, step: Step) -> queue.Lane:
    if step.action == "video.generate":
        return "video"
    return "batch" if batch.kind in BATCH_KINDS else "single"


def touch(session: Session, batch: Batch | str) -> None:
    """Tell the open pages that something changed."""
    batch_id = batch if isinstance(batch, str) else batch.id
    session.flush()
    session.execute(
        sa.update(Batch)
        .where(Batch.id == batch_id)
        .values(version=Batch.version + 1, updated_at=now())
        .execution_options(synchronize_session=False)
    )
    if isinstance(batch, Batch):
        session.expire(batch, ["version", "updated_at"])


def lock(session: Session, batch_id: str) -> Batch | None:
    """The batch, with its row locked: pause, resume and new steps take turns."""
    return session.scalar(
        sa.select(Batch).where(Batch.id == batch_id).with_for_update().execution_options(populate_existing=True)
    )


def already_ordered(session: Session, client_token: str) -> str | None:
    """The batch this very click has made before. The same click sent twice at once waits here."""
    session.execute(sa.select(sa.func.pg_advisory_xact_lock(sa.func.hashtextextended(f"order:{client_token}", 0))))
    return session.scalar(sa.select(Batch.id).where(Batch.client_token == client_token))


def create(
    session: Session,
    *,
    kind: str,
    user: User | None,
    title: str = "",
    settings: dict[str, Any] | None = None,
    client_token: str | None = None,
    catalogue_version_id: int | None = None,
) -> Batch:
    batch = Batch(
        kind=kind,
        title=title[:200],
        settings=settings or {},
        client_token=client_token,
        user_id=user.id if user else None,
        catalogue_version_id=catalogue_version_id or catalogue.published(session).id,
    )
    session.add(batch)
    session.flush()
    return batch


def add_item(
    session: Session,
    batch: Batch,
    *,
    name: str = "",
    upload_id: str | None = None,
    params: dict[str, Any] | None = None,
) -> Item:
    position = session.scalar(
        sa.select(sa.func.coalesce(sa.func.max(Item.position), 0)).where(Item.batch_id == batch.id)
    )
    item = Item(
        batch_id=batch.id, name=name[:300], upload_id=upload_id, params=params or {}, position=(position or 0) + 1
    )
    session.add(item)
    session.flush()
    return item


def check_spec(session: Session, spec: StepSpec) -> None:
    if spec.action not in ACTIONS:
        raise BatchError("Nieznane zlecenie.")
    if KEY_FIELDS & spec.fields.keys():
        raise BatchError("Klucze API są zapisane na serwerze — strona ich nie wysyła.")
    uploads = {f["upload"] for f in spec.files if f.get("upload")}
    if uploads:
        found = session.scalar(sa.select(sa.func.count()).select_from(Upload).where(Upload.id.in_(uploads)))
        if found != len(uploads):
            raise BatchError("Jednego z wgranych zdjęć już nie ma na serwerze. Wgraj je ponownie.")


def add_step(session: Session, batch: Batch, item: Item, spec: StepSpec, *, user: User | None) -> Step:
    """Order one render. Earlier steps with the same key stop counting."""
    if batch.status == CANCELLED:
        raise BatchError("Ta partia została anulowana.")
    check_spec(session, spec)
    fields = dict(spec.fields)
    surface = ACTIONS[spec.action].surface
    version = _catalogue_for(session, batch)
    if surface and not fields.get("model"):  # frozen now, so a later change of the default cannot mix models
        fields["model"] = version.payload["default_models"].get(surface, "")
    supersede(session, item, [spec.key])
    step = Step(
        batch_id=batch.id,
        item_id=item.id,
        key=spec.key,
        action=spec.action,
        fields=fields,
        files=spec.files,
        model=str(fields.get("model") or ""),
        user_id=user.id if user else None,
        catalogue_version_id=version.id,
        status=PAUSED if batch.status == PAUSED else QUEUED,
    )
    session.add(step)
    if step.status == QUEUED:
        queue.enqueue(session, step, lane=lane_of(batch, step))
    touch(session, batch)
    return step


def _catalogue_for(session: Session, batch: Batch) -> CatalogueVersion:
    """A long batch keeps the catalogue it started with, so all its photos match. A person working on
    one photo gets the newest one. A test of the draft stays with the draft."""
    version = catalogue.get(session, batch.catalogue_version_id)
    follows = batch.kind not in BATCH_KINDS and version.status == PUBLISHED
    return catalogue.published(session) if follows else version


def supersede(session: Session, item: Item, keys: list[str]) -> None:
    """These steps of the photo are being done again (or depend on one that is)."""
    if session.scalar(
        sa.select(Step.id).where(
            Step.item_id == item.id,
            Step.key.in_(keys),
            Step.superseded.is_(False),
            Step.status.in_((QUEUED, "running")),
        )
    ):
        raise BatchError("To zdjęcie jest już w kolejce — poczekaj, aż się skończy.")
    session.execute(
        sa.update(Step)
        .where(Step.item_id == item.id, Step.key.in_(keys), Step.superseded.is_(False))
        .values(superseded=True)
        .execution_options(synchronize_session="fetch")
    )
    # Steps that waited in a paused batch are replaced, not resumed later.
    session.execute(
        sa.update(Step)
        .where(Step.item_id == item.id, Step.key.in_(keys), Step.superseded.is_(True), Step.status == PAUSED)
        .values(status=CANCELLED, finished_at=now())
        .execution_options(synchronize_session="fetch")
    )


def pause(session: Session, batch: Batch, *, code: str = "USER", reason: str = "") -> None:
    if batch.status != ACTIVE:
        return
    batch.status, batch.pause_code, batch.pause_reason = PAUSED, code, reason[:500]
    session.execute(
        sa.update(Step)
        .where(Step.batch_id == batch.id, Step.status == QUEUED)
        .values(status=PAUSED)
        .execution_options(synchronize_session="fetch")
    )
    touch(session, batch)


def resume(session: Session, batch: Batch) -> int:
    """Put everything that waits back into the queue. Returns how many steps."""
    if batch.status == CANCELLED:
        raise BatchError("Ta partia została anulowana.")
    batch.status, batch.pause_code, batch.pause_reason = ACTIVE, "", ""
    steps = session.scalars(
        sa.select(Step).where(Step.batch_id == batch.id, Step.status == PAUSED).order_by(Step.queued_at)
    )
    count = 0
    for step in steps.all():
        requeue(session, batch, step)
        count += 1
    touch(session, batch)
    return count


def requeue(session: Session, batch: Batch, step: Step, delay_s: float = 0) -> None:
    step.status, step.run_no = QUEUED, step.run_no + 1
    queue.enqueue(session, step, lane=lane_of(batch, step), delay_s=delay_s)


def retry_failed(session: Session, batch: Batch, item_ids: list[str] | None = None) -> int:
    """Order the failed steps again, with a fresh set of tries."""
    if batch.status == CANCELLED:
        raise BatchError("Ta partia została anulowana.")
    query = sa.select(Step).where(Step.batch_id == batch.id, Step.status == FAILED, Step.superseded.is_(False))
    if item_ids is not None:
        query = query.where(Step.item_id.in_(item_ids))
    steps = session.scalars(query.order_by(Step.queued_at)).all()
    for step in steps:
        step.attempts = step.starts = 0
        step.error_code = step.error = step.error_detail = ""
        step.finished_at = None
        if batch.status == PAUSED:
            step.status = PAUSED
        else:
            requeue(session, batch, step)
    touch(session, batch)
    return len(steps)


def cancel(session: Session, batch: Batch) -> None:
    """Drop what waits. A render that is running finishes (it is already paid for)."""
    batch.status, batch.pause_code, batch.pause_reason = CANCELLED, "", ""
    session.execute(
        sa.update(Step)
        .where(Step.batch_id == batch.id, Step.status.in_((QUEUED, PAUSED)))
        .values(status=CANCELLED, finished_at=now())
        .execution_options(synchronize_session="fetch")
    )
    touch(session, batch)


def open_steps(session: Session, batch_id: str) -> int:
    query = sa.select(sa.func.count()).select_from(Step).where(Step.batch_id == batch_id, Step.status.in_(STEP_OPEN))
    return session.scalar(query) or 0
