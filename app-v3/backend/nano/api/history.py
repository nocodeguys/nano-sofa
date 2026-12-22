"""Every render of everybody: the list and one render in detail."""

from __future__ import annotations

import re
from datetime import date, datetime
from typing import Annotated, Any, Literal

import sqlalchemy as sa
from fastapi import APIRouter, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import aliased, joinedload

from nano import storage
from nano.api.deps import Db, problem
from nano.api.schemas import UploadOut, Verdict, user_name
from nano.api.traces import has_trace
from nano.engine.actions import ACTIONS
from nano.engine.adapter import get_engine
from nano.models import ACCEPTED, DONE, FAILED, Batch, CatalogueVersion, Item, Step, Upload, User

router = APIRouter(prefix="/api", tags=["history"])

TIMEZONE = "Europe/Warsaw"  # what "a day" means to the people who use the app
MASK_ACTIONS = tuple(name for name in ACTIONS if name.endswith(".mask"))
PictureType = Literal["image", "video", "mask"]
_PICTURE_KEYS: tuple[tuple[str, PictureType], ...] = (
    ("image_url", "image"),
    ("video_url", "video"),
    ("mask_url", "mask"),
)
_OUTPUT = re.compile(r"^/api/outputs/([^/?#]+)$")
# Parts of an engine answer that the details show in a place of their own.
_SHOWN_ELSEWHERE = frozenset({"success", "cost", "total_cost", "model", "generation_id", "elapsed_ms"})


class PictureOut(BaseModel):
    url: str
    type: PictureType
    missing: bool = Field(description="the file was cleaned up: show a note, not a broken picture")
    generation_id: str
    has_trace: bool = Field(description="GET /api/traces/{generation_id} knows the exact prompt")
    color: str = Field(description="which colour of a set; empty for a single picture")


class RenderOut(BaseModel):
    """One finished render (a step of a batch)."""

    id: str
    batch_id: str
    item_id: str
    kind: str
    action: str
    label: str
    name: str
    batch_title: str
    status: Literal["done", "failed"]
    superseded: bool
    verdict: Verdict
    imported: bool
    user_name: str
    model: str
    model_label: str
    cost: float
    finished_at: datetime
    elapsed_s: float | None
    pictures: list[PictureOut]
    error: str
    error_code: str


class HistoryPage(BaseModel):
    renders: list[RenderOut]
    next_cursor: str | None
    total: int | None = Field(description="how many match; only on the first page")


class UsedFile(BaseModel):
    field: str
    name: str
    url: str
    missing: bool


class CatalogueUsed(BaseModel):
    id: int
    status: Literal["draft", "published", "test"]
    note: str
    published_at: datetime | None


class RenderDetails(RenderOut):
    fields: dict[str, Any] = Field(description="what was sent to the engine")
    result: dict[str, Any] = Field(description="plain facts of the engine's answer: resolution, format, quality …")
    files: list[UsedFile]
    source: UploadOut | None
    attempts: int
    queued_at: datetime
    started_at: datetime | None
    error_detail: str
    catalogue: CatalogueUsed | None


class PersonOut(BaseModel):
    id: int
    name: str


class ModelName(BaseModel):
    id: str
    label: str


class HistoryFilters(BaseModel):
    """What the filters above the list offer."""

    people: list[PersonOut]
    kinds: list[str]
    models: list[ModelName]


# ---- finding renders ----------------------------------------------------------
Conditions = list[sa.ColumnElement[bool]]
State = Literal["all", "accepted", "failed"]
_STATUSES: dict[State, tuple[str, ...]] = {"all": (DONE, FAILED), "accepted": (DONE,), "failed": (FAILED,)}


def _day_start(day: date) -> sa.ColumnElement[datetime]:
    """Midnight in Poland as a point in time (Postgres knows about summer time)."""
    return sa.func.timezone(TIMEZONE, sa.cast(day.isoformat(), sa.DateTime(timezone=False)))


def in_days(when: Any, first: date | None, last: date | None) -> Conditions:
    found: Conditions = []
    if first:
        found.append(when >= _day_start(first))
    if last:
        found.append(when < _day_start(date.fromordinal(last.toordinal() + 1)))
    return found


def _is_newest_accepted() -> Conditions:
    """The verdict belongs to the photo; what the person accepted is its newest finished render."""
    later = aliased(Step)
    newer = sa.exists().where(
        later.item_id == Step.item_id,
        later.status == DONE,
        later.superseded.is_(False),
        later.finished_at > Step.finished_at,
    )
    return [Item.verdict == ACCEPTED, Step.superseded.is_(False), ~newer]


def _read_cursor(cursor: str) -> tuple[datetime, str]:
    at, _, step_id = cursor.partition("~")
    try:
        return datetime.fromisoformat(at), step_id
    except ValueError as exc:
        raise problem(400, "Nieprawidłowy adres strony historii.", "BAD_CURSOR") from exc


def _newest_ids(state: State, conditions: Conditions, cursor: str, limit: int) -> sa.Select[Any]:
    """The ids of one page. Each status is read on its own, in the order of the index
    (status, finished_at), so the first page costs the same with 500 and with 500 000 renders."""
    position: Conditions = []
    if cursor:
        at, step_id = _read_cursor(cursor)
        position = [Step.finished_at <= at, sa.or_(Step.finished_at < at, Step.id < step_id)]
    parts = [
        sa.select(Step.id, Step.finished_at)
        .join(Batch, Batch.id == Step.batch_id)
        .join(Item, Item.id == Step.item_id)
        .where(Step.status == status, Step.finished_at.is_not(None), *conditions, *position)
        .order_by(Step.finished_at.desc(), Step.id.desc())
        .limit(limit)
        .subquery()
        for status in _STATUSES[state]
    ]
    both = sa.union_all(*(sa.select(part) for part in parts)).subquery()
    return sa.select(both.c.id).order_by(both.c.finished_at.desc(), both.c.id.desc()).limit(limit)


def _load(db: Db, ids: list[str]) -> list[Step]:
    query = sa.select(Step).where(Step.id.in_(ids)).options(joinedload(Step.batch), joinedload(Step.item))
    by_id = {s.id: s for s in db.scalars(query)}
    return [by_id[i] for i in ids if i in by_id]


# ---- showing them ---------------------------------------------------------------
def model_label(model_id: str) -> str:
    get_engine()  # makes the old code importable
    from app.core.model_registry import registry
    from app.core.video_generator import VIDEO_MODELS

    known = registry.get(model_id)
    if known:
        return str(known.short)
    return next((str(m["label"]) for m in VIDEO_MODELS if m["id"] == model_id), model_id)


def _names(db: Db, steps: list[Step]) -> dict[int | None, str]:
    ids = {s.user_id for s in steps if s.user_id is not None}
    return {u.id: user_name(u) for u in db.scalars(sa.select(User).where(User.id.in_(ids)))} if ids else {}


def _pictures(result: Any) -> list[PictureOut]:
    """Every picture named in an engine answer; a colour set has one per colour."""
    if isinstance(result, list):
        return [p for value in result for p in _pictures(value)]
    if not isinstance(result, dict):
        return []
    found = []
    generation_id = str(result.get("generation_id") or "")
    for key, kind in _PICTURE_KEYS:
        match = _OUTPUT.match(str(result.get(key) or ""))
        if match:
            found.append(
                PictureOut(
                    url=match.group(0),
                    type=kind,
                    missing=storage.output_path(match.group(1)) is None,
                    generation_id=generation_id,
                    has_trace=has_trace(generation_id),
                    color=str(result.get("color") or ""),
                )
            )
    return found + [p for value in result.values() for p in _pictures(value)]


def _elapsed(step: Step) -> float | None:
    measured = (step.result or {}).get("elapsed_ms")
    if isinstance(measured, int | float) and measured > 0:
        return round(measured / 1000, 1)
    if step.started_at and step.finished_at and step.finished_at > step.started_at:
        return round((step.finished_at - step.started_at).total_seconds(), 1)
    return None


def _summary(step: Step, names: dict[int | None, str]) -> dict[str, Any]:
    action = ACTIONS.get(step.action)
    values = {name: getattr(step, name) for name in RenderOut.model_fields if hasattr(step, name)}
    return values | {
        "kind": step.batch.kind,
        "label": action.label if action else step.action,
        "name": step.item.name or step.batch.title,
        "batch_title": step.batch.title,
        "verdict": step.item.verdict,
        "imported": bool(step.batch.settings.get("imported")),
        "user_name": names.get(step.user_id, ""),
        "model_label": model_label(step.model),
        "elapsed_s": _elapsed(step),
        "pictures": _pictures(step.result),
    }


def _used_files(db: Db, step: Step) -> list[UsedFile]:
    found = []
    for entry in step.files:
        if entry.get("upload"):
            upload = db.get(Upload, entry["upload"])
            path = storage.upload_path(upload.path) if upload else None
            name, url = upload.name if upload else "", f"/api/uploads/{entry['upload']}/file"
        else:
            name = str(entry.get("output") or "")
            path, url = storage.output_path(name), f"/api/outputs/{name}"
        found.append(UsedFile(field=entry["field"], name=name, url=url, missing=path is None or not path.is_file()))
    return found


@router.get("/history")
def list_history(
    db: Db,
    state: State = "all",
    kind: Annotated[list[str] | None, Query()] = None,
    user: int | None = None,
    model: str = "",
    q: Annotated[str, Query(max_length=200, description="words in the name of the photo or the batch")] = "",
    first_day: date | None = None,
    last_day: date | None = None,
    masks: Annotated[bool, Query(description="also the black and white masks")] = False,
    cursor: Annotated[str, Query(max_length=100, description="next_cursor of the page before")] = "",
    limit: Annotated[int, Query(ge=1, le=200)] = 60,
) -> HistoryPage:
    """Finished renders, newest first."""
    conditions = in_days(Step.finished_at, first_day, last_day)
    if kind:
        conditions.append(Batch.kind.in_(kind))
    if user is not None:
        conditions.append(Step.user_id == user)
    if model:
        conditions.append(Step.model == model)
    for word in q.split()[:6]:
        in_title = Batch.title.icontains(word, autoescape=True)
        conditions.append(sa.or_(Item.name.icontains(word, autoescape=True), in_title))
    if not masks and state != "failed":
        conditions.append(Step.action.not_in(MASK_ACTIONS))
    if state == "accepted":
        conditions += _is_newest_accepted()

    ids = list(db.scalars(_newest_ids(state, conditions, cursor, limit + 1)))
    steps = _load(db, ids[:limit])
    next_cursor = total = None
    if len(ids) > limit and steps and steps[-1].finished_at:
        next_cursor = f"{steps[-1].finished_at.isoformat()}~{steps[-1].id}"
    if not cursor:
        total = db.scalar(
            sa.select(sa.func.count())
            .select_from(Step)
            .join(Batch, Batch.id == Step.batch_id)
            .join(Item, Item.id == Step.item_id)
            .where(Step.status.in_(_STATUSES[state]), Step.finished_at.is_not(None), *conditions)
        )
    names = _names(db, steps)
    return HistoryPage(renders=[RenderOut(**_summary(s, names)) for s in steps], next_cursor=next_cursor, total=total)


@router.get("/history/filters")
def history_filters(db: Db) -> HistoryFilters:
    people = db.scalars(sa.select(User).order_by(User.name, User.email))
    kinds = db.scalars(sa.select(Batch.kind).distinct().order_by(Batch.kind))
    models = db.scalars(sa.select(Step.model).where(Step.status == DONE, Step.model != "").distinct())
    return HistoryFilters(
        people=[PersonOut(id=u.id, name=user_name(u)) for u in people],
        kinds=list(kinds),
        models=sorted((ModelName(id=m, label=model_label(m)) for m in models), key=lambda m: m.label.lower()),
    )


@router.get("/history/{step_id}")
def get_render(step_id: str, db: Db) -> RenderDetails:
    step = next(iter(_load(db, [step_id])), None)
    if step is None or step.status not in (DONE, FAILED) or step.finished_at is None:
        raise problem(404, "Nie ma takiego zdjęcia w historii — mogło zostać usunięte.", "NOT_FOUND")
    version_id = step.catalogue_version_id or step.batch.catalogue_version_id
    version = db.get(CatalogueVersion, version_id) if version_id else None
    facts = {
        key: value
        for key, value in (step.result or {}).items()
        if isinstance(value, str | int | float | bool)
        and key not in _SHOWN_ELSEWHERE
        and not str(value).startswith("/api/")
    }
    return RenderDetails(
        **_summary(step, _names(db, [step])),
        fields=step.fields,
        result=facts,
        files=_used_files(db, step),
        source=UploadOut.of(step.item.upload) if step.item.upload else None,
        attempts=step.attempts,
        queued_at=step.queued_at,
        started_at=step.started_at,
        error_detail=step.error_detail,
        catalogue=CatalogueUsed.model_validate(version, from_attributes=True) if version else None,
    )
