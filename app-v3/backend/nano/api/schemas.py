"""Shapes of the API answers. The TypeScript types of the pages are made from these."""

from __future__ import annotations

from collections import Counter
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

from nano.engine.actions import ACTIONS
from nano.models import Batch, Item, Step, Upload, User

StepStatus = Literal["queued", "running", "paused", "done", "failed", "cancelled"]
BatchStatus = Literal["active", "paused", "cancelled"]
Verdict = Literal["", "accepted", "rejected"]


class ErrorOut(BaseModel):
    error: str
    error_code: str


class UserOut(BaseModel):
    id: int
    email: str
    name: str
    role: Literal["admin", "user"]
    active: bool
    created_at: datetime
    last_login_at: datetime | None

    @classmethod
    def of(cls, user: User) -> UserOut:
        return cls.model_validate(user, from_attributes=True)


class UploadOut(BaseModel):
    id: str
    name: str
    width: int
    height: int
    bytes: int
    url: str
    thumb_url: str

    @classmethod
    def of(cls, upload: Upload) -> UploadOut:
        base = f"/api/uploads/{upload.id}"
        return cls(
            id=upload.id,
            name=upload.name,
            width=upload.width,
            height=upload.height,
            bytes=upload.bytes,
            url=f"{base}/file",
            thumb_url=f"{base}/thumb",
        )


class StepOut(BaseModel):
    """One render. ``result`` is the engine's answer: ``image_url``, ``mask_url``,
    ``video_url``, ``warning``, ``generation_id`` … depending on the action."""

    id: str
    item_id: str
    key: str
    action: str
    label: str
    status: StepStatus
    superseded: bool
    attempts: int
    cost: float
    model: str
    fields: dict[str, Any]
    files: list[dict[str, str]]
    result: dict[str, Any] | None
    error_code: str
    error: str
    error_detail: str
    retryable: bool
    queued_at: datetime
    started_at: datetime | None
    finished_at: datetime | None

    @classmethod
    def of(cls, step: Step) -> StepOut:
        action = ACTIONS.get(step.action)
        values = {name: getattr(step, name) for name in cls.model_fields if name != "label"}
        return cls(label=action.label if action else step.action, **values)


class ItemOut(BaseModel):
    id: str
    position: int
    name: str
    params: dict[str, Any]
    verdict: Verdict
    upload: UploadOut | None
    steps: list[StepOut]

    @classmethod
    def of(cls, item: Item) -> ItemOut:
        return cls(
            id=item.id,
            position=item.position,
            name=item.name,
            params=item.params,
            verdict=item.verdict,
            upload=UploadOut.of(item.upload) if item.upload else None,
            steps=[StepOut.of(s) for s in item.steps],
        )


class BatchSummary(BaseModel):
    id: str
    kind: str
    title: str
    status: BatchStatus
    pause_code: str
    pause_reason: str
    version: int
    catalogue_version_id: int | None
    user_name: str
    created_at: datetime
    updated_at: datetime
    item_count: int
    accepted_count: int
    # How many current (not superseded) steps are in each status.
    step_counts: dict[str, int]
    cost: float = Field(description="USD, with every repeated render")
    preview_url: str | None


class BatchOut(BatchSummary):
    settings: dict[str, Any]
    items: list[ItemOut]


class BatchUnchanged(BaseModel):
    """The answer to ``GET /api/batches/{id}?since=N`` when nothing is newer than N."""

    unchanged: Literal[True] = True
    version: int


def result_image(step: Step) -> str | None:
    url = (step.result or {}).get("image_url")
    return str(url) if url else None


def user_name(user: User | None) -> str:
    return (user.name or user.email) if user else ""


def batch_out(batch: Batch) -> BatchOut:
    """Needs items → steps and items → upload loaded."""
    steps = [s for item in batch.items for s in item.steps]
    pictures = [url for s in steps if (url := result_image(s))]
    first_upload = next((i.upload for i in batch.items if i.upload), None)
    return BatchOut(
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
        item_count=len(batch.items),
        accepted_count=sum(1 for i in batch.items if i.verdict == "accepted"),
        step_counts=dict(Counter(s.status for s in steps if not s.superseded)),
        cost=round(sum(s.cost for s in steps), 6),
        preview_url=pictures[-1] if pictures else (UploadOut.of(first_upload).url if first_upload else None),
        settings=batch.settings,
        items=[ItemOut.of(i) for i in batch.items],
    )
