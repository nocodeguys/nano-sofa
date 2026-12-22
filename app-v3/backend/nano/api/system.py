"""Is everything running? For Coolify (``/healthz``) and for the people using the app."""

from __future__ import annotations

from datetime import datetime

import sqlalchemy as sa
from fastapi import APIRouter
from pydantic import BaseModel, Field

from nano import storage
from nano.api.deps import Db
from nano.db import get_engine
from nano.health import WORKER_SILENT_AFTER
from nano.models import QUEUED, RUNNING, AppState, Step, now
from nano.settings import get_settings

public_router = APIRouter(tags=["system"])
router = APIRouter(prefix="/api", tags=["system"])


class Health(BaseModel):
    ok: bool
    build: str


class BackupStatus(BaseModel):
    """The nightly copy of photos to a storage (``nano.backup``)."""

    enabled: bool
    at: datetime | None = Field(None, description="the last try")
    last_ok: datetime | None = None
    ok: bool = True
    error: str = ""
    copied: int = 0
    waiting: int = 0


class NightlyStatus(BaseModel):
    """The nightly clean-up (``nano.cleanup``)."""

    at: datetime | None = None
    ok: bool = True
    error: str = ""
    files: int = 0
    bytes: int = 0


class SystemStatus(BaseModel):
    build: str
    worker_alive: bool
    worker_build: str
    worker_seen_at: datetime | None
    # False: the web app and the worker have different data folders, no photo can arrive.
    folder_shared: bool
    jobs_waiting: int
    jobs_running: int
    disk_percent: float
    disk_free: float = Field(description="bytes")
    disk_warning: bool
    disk_warn_percent: int
    keys: dict[str, bool]
    backup: BackupStatus
    nightly: NightlyStatus
    fake_ai: bool


@public_router.get("/healthz")
def healthz() -> Health:
    with get_engine().connect() as connection:  # never waits behind the pages (nano.api.limits)
        connection.execute(sa.text("select 1"))
    return Health(ok=True, build=get_settings().build_sha[:12])


@router.get("/system")
def system_status(db: Db) -> SystemStatus:
    settings = get_settings()
    notes = {s.key: s for s in db.scalars(sa.select(AppState).where(AppState.key.in_(("worker", "backup", "nightly"))))}
    worker = notes.get("worker")
    open_steps = sa.select(Step.status, sa.func.count()).where(Step.status.in_((QUEUED, RUNNING)))
    counts = {status: number for status, number in db.execute(open_steps.group_by(Step.status))}
    disk = storage.disk_usage()
    return SystemStatus(
        build=settings.build_sha[:12],
        worker_alive=bool(worker and worker.updated_at > now() - WORKER_SILENT_AFTER),
        worker_build=str(worker.value.get("build", "")) if worker else "",
        worker_seen_at=worker.updated_at if worker else None,
        folder_shared=not worker or worker.value.get("folder") in (None, storage.folder_id()),
        jobs_waiting=counts.get(QUEUED, 0),
        jobs_running=counts.get(RUNNING, 0),
        disk_percent=disk["percent"],
        disk_free=disk["free"],
        disk_warning=disk["percent"] >= settings.disk_warn_percent,
        disk_warn_percent=settings.disk_warn_percent,
        keys={
            "gemini": bool(settings.gemini_api_key),
            "openrouter": bool(settings.openrouter_api_key),
            "openai": bool(settings.openai_api_key),
        },
        backup=BackupStatus(enabled=settings.backup_enabled, **_known(BackupStatus, notes.get("backup"))),
        nightly=NightlyStatus(**_known(NightlyStatus, notes.get("nightly"))),
        fake_ai=settings.fake_ai,
    )


def _known(model: type[BaseModel], note: AppState | None) -> dict[str, object]:
    """Only the fields the answer has; notes may hold more."""
    return {k: v for k, v in note.value.items() if k in model.model_fields} if note else {}
