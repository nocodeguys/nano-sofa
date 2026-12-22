"""Database tables.

One idea carries the whole app: every render belongs to a batch. A single
render on the Studio page is a batch with one item.

    Batch ──< Item (one photo) ──< Step (one paid render) ──< StoredFile

Steps are never changed after they finish. Doing something again adds a step and
marks the older ones ``superseded``, so history and real cost stay complete.
"""

from __future__ import annotations

import secrets
from datetime import UTC, datetime
from typing import Any

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

# Batch.status
ACTIVE, PAUSED, CANCELLED = "active", "paused", "cancelled"
# Step.status ("paused": waits for the batch to be resumed)
QUEUED, RUNNING, DONE, FAILED = "queued", "running", "done", "failed"
STEP_OPEN = (QUEUED, RUNNING, PAUSED)
# Item.verdict
ACCEPTED, REJECTED = "accepted", "rejected"
# CatalogueVersion.status ("test": the frozen copy of a draft one test render used)
DRAFT, PUBLISHED, TEST = "draft", "published", "test"


def new_id() -> str:
    return secrets.token_hex(8)


def now() -> datetime:
    return datetime.now(UTC)


class Base(DeclarativeBase):
    type_annotation_map = {
        dict[str, Any]: JSONB,
        list[Any]: JSONB,
        datetime: sa.DateTime(timezone=True),
    }


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(sa.String(200), unique=True)  # always lower case
    name: Mapped[str] = mapped_column(sa.String(120), default="")
    password_hash: Mapped[str] = mapped_column(sa.String(200))
    role: Mapped[str] = mapped_column(sa.String(10), default="user")  # "admin" | "user"
    active: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(default=now)
    last_login_at: Mapped[datetime | None]


class LoginSession(Base):
    __tablename__ = "login_sessions"
    token_hash: Mapped[str] = mapped_column(sa.String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(sa.ForeignKey("users.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(default=now)
    expires_at: Mapped[datetime]
    user: Mapped[User] = relationship()


class LoginAttempt(Base):
    """Wrong passwords, for the limit in ``nano.security``."""

    __tablename__ = "login_attempts"
    id: Mapped[int] = mapped_column(sa.BigInteger, primary_key=True)
    address: Mapped[str] = mapped_column(sa.String(64), index=True)
    at: Mapped[datetime] = mapped_column(default=now, index=True)


class Upload(Base):
    """A photo a person sent. The file is stored once per content (sha256)."""

    __tablename__ = "uploads"
    id: Mapped[str] = mapped_column(sa.String(32), primary_key=True, default=new_id)
    sha256: Mapped[str] = mapped_column(sa.String(64), index=True)
    name: Mapped[str] = mapped_column(sa.String(300))
    path: Mapped[str] = mapped_column(sa.String(200))  # relative to uploads_dir
    mime: Mapped[str] = mapped_column(sa.String(40))
    bytes: Mapped[int]
    width: Mapped[int]
    height: Mapped[int]
    user_id: Mapped[int | None] = mapped_column(sa.ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(default=now, index=True)
    backed_up_at: Mapped[datetime | None]


class CatalogueVersion(Base):
    """One complete catalogue: JSON payload + picture files by content hash.

    There is at most one draft. "Undo" publishes a copy of an older version, so
    the history only ever grows.
    """

    __tablename__ = "catalogue_versions"
    id: Mapped[int] = mapped_column(primary_key=True)
    status: Mapped[str] = mapped_column(sa.String(12), index=True)
    # {"catalog": catalog.json, "meli": palette.json, "default_models": {page: model id}}
    payload: Mapped[dict[str, Any]]
    # {"material-references/boucle.jpg": sha256, "scene-references/…", "meli-references/…"}
    files: Mapped[dict[str, Any]] = mapped_column(default=dict)
    base_id: Mapped[int | None] = mapped_column(sa.ForeignKey("catalogue_versions.id", ondelete="SET NULL"))
    revision: Mapped[int] = mapped_column(default=1)  # of the draft: guards two people editing at once
    note: Mapped[str] = mapped_column(sa.String(500), default="")
    author_id: Mapped[int | None] = mapped_column(sa.ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(default=now)
    updated_at: Mapped[datetime] = mapped_column(default=now, onupdate=now)
    published_at: Mapped[datetime | None] = mapped_column(index=True)
    author: Mapped[User | None] = relationship()


class Batch(Base):
    __tablename__ = "batches"
    id: Mapped[str] = mapped_column(sa.String(32), primary_key=True, default=new_id)
    # The page that made it: studio, series, video, editorial, lab, retusz, meli,
    # meli-batch, meli-scene, catalogue-test, import
    kind: Mapped[str] = mapped_column(sa.String(24), index=True)
    title: Mapped[str] = mapped_column(sa.String(200), default="")
    settings: Mapped[dict[str, Any]] = mapped_column(default=dict)
    status: Mapped[str] = mapped_column(sa.String(12), default=ACTIVE)
    pause_code: Mapped[str] = mapped_column(sa.String(60), default="")
    pause_reason: Mapped[str] = mapped_column(sa.String(500), default="")
    # Goes up with every change; pages ask "anything newer than N?".
    version: Mapped[int] = mapped_column(sa.BigInteger, default=1)
    # Guards against a double click or a repeated request creating two batches.
    client_token: Mapped[str | None] = mapped_column(sa.String(64), unique=True)
    catalogue_version_id: Mapped[int | None] = mapped_column(sa.ForeignKey("catalogue_versions.id"))
    user_id: Mapped[int | None] = mapped_column(sa.ForeignKey("users.id", ondelete="SET NULL"), index=True)
    created_at: Mapped[datetime] = mapped_column(default=now, index=True)
    updated_at: Mapped[datetime] = mapped_column(default=now, onupdate=now)
    items: Mapped[list[Item]] = relationship(
        back_populates="batch", order_by="Item.position", cascade="all, delete-orphan", passive_deletes=True
    )
    user: Mapped[User | None] = relationship()


class Item(Base):
    __tablename__ = "items"
    id: Mapped[str] = mapped_column(sa.String(32), primary_key=True, default=new_id)
    batch_id: Mapped[str] = mapped_column(sa.ForeignKey("batches.id", ondelete="CASCADE"), index=True)
    position: Mapped[int] = mapped_column(default=0)
    name: Mapped[str] = mapped_column(sa.String(300), default="")
    upload_id: Mapped[str | None] = mapped_column(sa.ForeignKey("uploads.id", ondelete="SET NULL"), index=True)
    params: Mapped[dict[str, Any]] = mapped_column(default=dict)
    verdict: Mapped[str] = mapped_column(sa.String(10), default="")
    created_at: Mapped[datetime] = mapped_column(default=now)
    batch: Mapped[Batch] = relationship(back_populates="items")
    upload: Mapped[Upload | None] = relationship()
    steps: Mapped[list[Step]] = relationship(
        back_populates="item", order_by="Step.queued_at, Step.id", cascade="all, delete-orphan", passive_deletes=True
    )


class Step(Base):
    """One call of the engine (one action of ``nano.engine.actions``)."""

    __tablename__ = "steps"
    __table_args__ = (sa.Index("ix_steps_status_finished", "status", "finished_at"),)
    id: Mapped[str] = mapped_column(sa.String(32), primary_key=True, default=new_id)
    batch_id: Mapped[str] = mapped_column(sa.ForeignKey("batches.id", ondelete="CASCADE"), index=True)
    item_id: Mapped[str] = mapped_column(sa.ForeignKey("items.id", ondelete="CASCADE"), index=True)
    key: Mapped[str] = mapped_column(sa.String(24), default="render")  # "mask", "background", "fill", "render"
    action: Mapped[str] = mapped_column(sa.String(40))
    fields: Mapped[dict[str, Any]] = mapped_column(default=dict)
    files: Mapped[list[Any]] = mapped_column(default=list)  # [{"field", "upload"} | {"field", "output"}]
    status: Mapped[str] = mapped_column(sa.String(12), default=QUEUED)
    superseded: Mapped[bool] = mapped_column(default=False)
    run_no: Mapped[int] = mapped_column(default=1)  # one queue entry per run
    attempts: Mapped[int] = mapped_column(default=0)  # finished tries, good or bad
    starts: Mapped[int] = mapped_column(default=0)  # also counts tries a restart cut off
    cost: Mapped[float] = mapped_column(default=0.0)
    model: Mapped[str] = mapped_column(sa.String(80), default="")
    result: Mapped[dict[str, Any] | None]
    error_code: Mapped[str] = mapped_column(sa.String(60), default="")
    error: Mapped[str] = mapped_column(sa.String(1000), default="")
    error_detail: Mapped[str] = mapped_column(sa.Text, default="")
    retryable: Mapped[bool] = mapped_column(default=False)
    user_id: Mapped[int | None] = mapped_column(sa.ForeignKey("users.id", ondelete="SET NULL"))
    catalogue_version_id: Mapped[int | None] = mapped_column(sa.ForeignKey("catalogue_versions.id"))
    queued_at: Mapped[datetime] = mapped_column(default=now)
    started_at: Mapped[datetime | None]
    finished_at: Mapped[datetime | None]
    item: Mapped[Item] = relationship(back_populates="steps")
    batch: Mapped[Batch] = relationship()


class StoredFile(Base):
    """A file in the outputs folder that a step made. Drives clean-up and backup."""

    __tablename__ = "stored_files"
    name: Mapped[str] = mapped_column(sa.String(200), primary_key=True)
    step_id: Mapped[str | None] = mapped_column(sa.ForeignKey("steps.id", ondelete="SET NULL"), index=True)
    role: Mapped[str] = mapped_column(sa.String(12))  # "result" | "master" | "mask" | "raw" | "import"
    bytes: Mapped[int] = mapped_column(sa.BigInteger, default=0)
    created_at: Mapped[datetime] = mapped_column(default=now, index=True)
    backed_up_at: Mapped[datetime | None]
    deleted_at: Mapped[datetime | None]


class PastCost(Base):
    """What a render cost whose batch was deleted: deleting photos must not change last month's total."""

    __tablename__ = "past_costs"
    id: Mapped[int] = mapped_column(sa.BigInteger, primary_key=True)
    finished_at: Mapped[datetime] = mapped_column(index=True)
    user_id: Mapped[int | None] = mapped_column(sa.ForeignKey("users.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(sa.String(24))
    model: Mapped[str] = mapped_column(sa.String(120))
    status: Mapped[str] = mapped_column(sa.String(12))
    cost: Mapped[float]


class AppState(Base):
    """Small facts that outlive a restart: last backup, worker heartbeat, disk warning."""

    __tablename__ = "app_state"
    key: Mapped[str] = mapped_column(sa.String(60), primary_key=True)
    value: Mapped[dict[str, Any]]
    updated_at: Mapped[datetime] = mapped_column(default=now, onupdate=now)
