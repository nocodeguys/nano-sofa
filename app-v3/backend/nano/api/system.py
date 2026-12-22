"""Is everything running? For Coolify (``/healthz``) and for the people using the app."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

import sqlalchemy as sa
from fastapi import APIRouter
from pydantic import BaseModel

from nano import storage
from nano.api.deps import Db
from nano.models import QUEUED, RUNNING, AppState, Step, now
from nano.settings import get_settings

public_router = APIRouter(tags=["system"])
router = APIRouter(prefix="/api", tags=["system"])
WORKER_SILENT_AFTER = timedelta(seconds=90)


class Health(BaseModel):
    ok: bool
    build: str


class SystemStatus(BaseModel):
    build: str
    worker_alive: bool
    worker_build: str
    jobs_waiting: int
    jobs_running: int
    disk_percent: float
    disk_warning: bool
    keys: dict[str, bool]
    backup: dict[str, Any] | None
    fake_ai: bool


@public_router.get("/healthz")
def healthz(db: Db) -> Health:
    db.execute(sa.text("select 1"))
    return Health(ok=True, build=get_settings().build_sha[:12])


@router.get("/system")
def system_status(db: Db) -> SystemStatus:
    settings = get_settings()
    worker = db.get(AppState, "worker")
    backup = db.get(AppState, "backup")
    rows = db.execute(
        sa.select(Step.status, sa.func.count()).where(Step.status.in_((QUEUED, RUNNING))).group_by(Step.status)
    )
    counts = {status: count for status, count in rows.tuples()}  # dict(rows) fails: a result has keys() too
    percent = storage.disk_usage()["percent"]
    return SystemStatus(
        build=settings.build_sha[:12],
        worker_alive=bool(worker and worker.updated_at > now() - WORKER_SILENT_AFTER),
        worker_build=str(worker.value.get("build", "")) if worker else "",
        jobs_waiting=counts.get(QUEUED, 0),
        jobs_running=counts.get(RUNNING, 0),
        disk_percent=percent,
        disk_warning=percent >= settings.disk_warn_percent,
        keys={
            "gemini": bool(settings.gemini_api_key),
            "openrouter": bool(settings.openrouter_api_key),
            "openai": bool(settings.openai_api_key),
        },
        backup=backup.value if backup else None,
        fake_ai=settings.fake_ai,
    )
