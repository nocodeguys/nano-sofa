"""The Katalog page (administrators): shared draft, checks, publishing, history."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Form, Query, Response, UploadFile
from pydantic import BaseModel, Field

from nano import catalogue, catalogue_check, catalogue_diff, catalogue_export
from nano.api.deps import AdminUser, Db
from nano.api.engine_config import file_urls
from nano.api.schemas import user_name
from nano.catalogue_check import Problem
from nano.catalogue_diff import Change
from nano.catalogue_pictures import MAX_BYTES, Area
from nano.catalogue_shape import CataloguePayload
from nano.models import CatalogueVersion

router = APIRouter(prefix="/api/catalogue", tags=["catalogue"])


class DraftInfo(BaseModel):
    author: str
    updated_at: datetime
    # False: somebody published or undid a version after this draft was started.
    from_current: bool


class CatalogueState(BaseModel):
    """What administrators edit: the draft, or the published version while there is none."""

    revision: int = Field(description="0 = no draft yet; send it with every change")
    draft: DraftInfo | None
    published_id: int
    payload: dict[str, Any] = Field(description="shape: CataloguePayload")
    files: dict[str, str]
    changes: list[Change]
    problems: list[Problem]


class VersionOut(BaseModel):
    id: int
    author: str
    note: str
    published_at: datetime
    current: bool
    changes: list[Change]


class DraftIn(BaseModel):
    revision: int
    payload: CataloguePayload


class PublishIn(BaseModel):
    revision: int
    note: str = Field("", max_length=500)


class RestoreIn(BaseModel):
    current_id: int = Field(description="the published version the person is looking at")


def _state(db: Db) -> CatalogueState:
    present, draft = catalogue.published(db), catalogue.draft(db)
    shown = draft or present
    info = None
    changes: list[Change] = []
    if draft is not None:
        info = DraftInfo(
            author=user_name(draft.author), updated_at=draft.updated_at, from_current=draft.base_id == present.id
        )
        changes = catalogue_diff.changes(present.payload, present.files, draft.payload, draft.files)
    return CatalogueState(
        revision=draft.revision if draft else 0,
        draft=info,
        published_id=present.id,
        payload=shown.payload,
        files=file_urls(shown.files),
        changes=changes,
        problems=catalogue_check.check(shown.payload, shown.files, before=present.payload).problems,
    )


@router.get("")
def get_catalogue(_admin: AdminUser, db: Db) -> CatalogueState:
    return _state(db)


@router.put("/draft")
def save_draft(body: DraftIn, admin: AdminUser, db: Db) -> CatalogueState:
    """Saves the whole draft; it may be unfinished."""
    catalogue.save_draft(db, payload=body.payload.raw(), revision=body.revision, user=admin)
    return _state(db)


@router.delete("/draft")
def discard_draft(revision: int, _admin: AdminUser, db: Db) -> CatalogueState:
    catalogue.discard_draft(db, revision)
    return _state(db)


@router.post("/draft/pictures")
def put_picture(
    file: UploadFile,
    revision: Annotated[int, Form()],
    area: Annotated[Area, Form()],
    entry_id: Annotated[str, Form()],
    role: Annotated[str, Form(description="materials: macro, left …; meli: 1–4 or `new`; else anything")],
    admin: AdminUser,
    db: Db,
) -> CatalogueState:
    data = file.file.read(MAX_BYTES + 1)
    catalogue.set_picture(db, area=area, entry_id=entry_id, role=role, data=data, revision=revision, user=admin)
    return _state(db)


@router.delete("/draft/pictures")
def delete_picture(revision: int, area: Area, entry_id: str, role: str, admin: AdminUser, db: Db) -> CatalogueState:
    catalogue.set_picture(db, area=area, entry_id=entry_id, role=role, data=None, revision=revision, user=admin)
    return _state(db)


@router.post("/publish")
def publish(body: PublishIn, admin: AdminUser, db: Db) -> CatalogueState:
    catalogue.publish(db, revision=body.revision, note=body.note, user=admin)
    return _state(db)


@router.get("/versions")
def list_versions(
    _admin: AdminUser, db: Db, limit: Annotated[int, Query(ge=1, le=50)] = 20, before: int | None = None
) -> list[VersionOut]:
    """Newest first, each with what it changed against the one before it."""
    current = catalogue.published(db).id
    rows = catalogue.history(db, limit + 1, before)
    older: list[CatalogueVersion | None] = [*rows[1:], None]
    return [
        VersionOut(
            id=version.id,
            author=user_name(version.author),
            note=version.note,
            published_at=version.published_at or version.created_at,
            current=version.id == current,
            changes=catalogue_diff.changes(old.payload, old.files, version.payload, version.files) if old else [],
        )
        for version, old in list(zip(rows, older, strict=True))[:limit]
    ]


@router.post("/versions/{version_id}/restore")
def restore_version(version_id: int, body: RestoreIn, admin: AdminUser, db: Db) -> CatalogueState:
    catalogue.restore(db, version_id, current_id=body.current_id, user=admin)
    return _state(db)


@router.post("/versions/{version_id}/edit")
def edit_version(version_id: int, admin: AdminUser, db: Db) -> CatalogueState:
    """An older version becomes the draft."""
    catalogue.edit_again(db, version_id, admin)
    return _state(db)


@router.get("/export", response_class=Response)
def export_catalogue(_admin: AdminUser, db: Db) -> Response:
    """The published catalogue as a ZIP, laid out like ``app-v2/``."""
    version = catalogue.published(db)
    name = f"nano-sofa-katalog-{version.id}.zip"
    headers = {"Content-Disposition": f'attachment; filename="{name}"'}
    return Response(catalogue_export.as_zip(version), media_type="application/zip", headers=headers)
