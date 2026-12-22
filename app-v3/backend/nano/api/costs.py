"""What the renders cost: per day or month, person, page and model."""

from __future__ import annotations

from datetime import date
from typing import Literal

import sqlalchemy as sa
from fastapi import APIRouter
from pydantic import BaseModel, Field

from nano.api.deps import Db
from nano.api.history import TIMEZONE, in_days, model_label
from nano.api.schemas import user_name
from nano.models import DONE, FAILED, Batch, PastCost, Step, User

router = APIRouter(prefix="/api", tags=["history"])


class CostLine(BaseModel):
    key: str = Field(description="day (2026-12-22), month (2026-12), user id, kind or model id")
    label: str
    cost: float
    renders: int
    failed: int


class CostReport(BaseModel):
    """USD. Every paid render counts, also the ones that were made again later."""

    total: CostLine
    periods: list[CostLine] = Field(description="oldest first; only days or months with renders")
    people: list[CostLine] = Field(description="like kinds and models: the most expensive first")
    kinds: list[CostLine]
    models: list[CostLine]


class _Sums:
    """The same rows added up under one kind of key."""

    def __init__(self) -> None:
        self.lines: dict[str, CostLine] = {}

    def add(self, key: str, cost: float, renders: int, failed: int) -> None:
        line = self.lines.setdefault(key, CostLine(key=key, label=key, cost=0, renders=0, failed=0))
        line.cost, line.renders, line.failed = line.cost + cost, line.renders + renders, line.failed + failed

    def named(self, labels: dict[str, str]) -> list[CostLine]:
        for line in self.lines.values():
            line.label, line.cost = labels.get(line.key, line.key), round(line.cost, 6)
        return sorted(self.lines.values(), key=lambda line: (-line.cost, -line.renders, line.label))


def _paid_renders(first_day: date | None, last_day: date | None) -> sa.Subquery:
    """Finished renders, and those whose photos were deleted since."""
    kept = (
        sa.select(Step.finished_at, Step.user_id, Batch.kind, Step.model, Step.status, Step.cost)
        .join(Batch, Batch.id == Step.batch_id)
        .where(Step.status.in_((DONE, FAILED)), Step.finished_at.is_not(None))
        .where(*in_days(Step.finished_at, first_day, last_day))
    )
    past = sa.select(
        PastCost.finished_at, PastCost.user_id, PastCost.kind, PastCost.model, PastCost.status, PastCost.cost
    ).where(*in_days(PastCost.finished_at, first_day, last_day))
    return sa.union_all(kept, past).subquery("paid")


@router.get("/costs")
def get_costs(
    db: Db,
    first_day: date | None = None,
    last_day: date | None = None,
    by: Literal["day", "month"] = "day",
    kind: str = "",
    user: int | None = None,
) -> CostReport:
    paid = _paid_renders(first_day, last_day)
    local_time = sa.func.timezone(TIMEZONE, paid.c.finished_at)
    period = sa.func.to_char(local_time, "YYYY-MM-DD" if by == "day" else "YYYY-MM").label("period")
    query = (
        sa.select(
            period,
            paid.c.user_id,
            paid.c.kind,
            paid.c.model,
            sa.func.sum(paid.c.cost),
            sa.func.count().filter(paid.c.status == DONE),
            sa.func.count().filter(paid.c.status == FAILED),
        )
        .select_from(paid)
        .group_by(sa.text("period"), paid.c.user_id, paid.c.kind, paid.c.model)
    )
    if kind:
        query = query.where(paid.c.kind == kind)
    if user is not None:
        query = query.where(paid.c.user_id == user)

    total, periods, people, kinds, models = _Sums(), _Sums(), _Sums(), _Sums(), _Sums()
    total.add("total", 0, 0, 0)
    for when, user_id, page, model, cost, renders, failed in db.execute(query):
        for sums, key in (
            (total, "total"),
            (periods, when),
            (people, str(user_id or "")),
            (kinds, page),
            (models, model),
        ):
            sums.add(key, float(cost or 0), renders, failed)
    names = {str(u.id): user_name(u) for u in db.scalars(sa.select(User))}
    return CostReport(
        total=total.named({"total": "Razem"})[0],
        periods=sorted(periods.named({}), key=lambda line: line.key),
        people=people.named({"": "bez konta", **names}),
        kinds=kinds.named({}),
        models=models.named({m: model_label(m) or "nieznany model" for m in models.lines}),
    )
