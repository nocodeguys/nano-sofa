"""What the pages need to draw themselves: the catalogue, models, prices, option lists."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel

from nano import catalogue, storage
from nano.api.deps import CurrentUser, Db, admin_user, problem
from nano.engine import snapshot
from nano.engine.actions import READ_PATHS
from nano.engine.adapter import get_engine
from nano.settings import get_settings

router = APIRouter(prefix="/api", tags=["config"])
Which = Literal["published", "draft"]


class AppConfig(BaseModel):
    catalogue_version_id: int
    # catalog.json + `color_index` (every colour as one flat list), as the old /catalog.js
    catalog: dict[str, Any]
    default_models: dict[str, str]
    # {"material-references/boucle.jpg": "/api/catalogue-files/<sha>/boucle.jpg"}
    files: dict[str, str]
    max_batch_photos: int
    max_upload_mb: int
    fake_ai: bool


def _version(db: Db, which: Which, user: CurrentUser) -> Any:
    if which == "draft":
        admin_user(user)
    version = catalogue.draft(db) if which == "draft" else catalogue.published(db)
    if version is None:
        raise problem(404, "Nie ma szkicu katalogu.", "NO_DRAFT")
    return version


def file_urls(files: dict[str, str]) -> dict[str, str]:
    return {name: f"/api/catalogue-files/{digest}/{name.rsplit('/', 1)[-1]}" for name, digest in files.items()}


@router.get("/app-config")
def app_config(user: CurrentUser, db: Db, which: Which = "published") -> AppConfig:
    from studio.catalog import flatten_colors

    version = _version(db, which, user)
    settings = get_settings()
    catalog = version.payload["catalog"]
    return AppConfig(
        catalogue_version_id=version.id,
        catalog={**catalog, "color_index": flatten_colors(catalog)},
        default_models=version.payload["default_models"],
        files=file_urls(version.files),
        max_batch_photos=settings.max_batch_photos,
        max_upload_mb=settings.max_upload_mb,
        fake_ai=settings.fake_ai,
    )


@router.get("/catalogue-files/{digest}/{name}", response_class=FileResponse)
def catalogue_file(digest: str, name: str) -> FileResponse:
    """A swatch or backdrop picture, by content hash (any catalogue version)."""
    path = snapshot.blob_path(digest)
    suffix = "." + name.rsplit(".", 1)[-1].lower()
    if len(digest) != 64 or not digest.isalnum() or suffix not in storage.MEDIA_TYPES or not path.is_file():
        raise problem(404, "Tego pliku już nie ma.", "NOT_FOUND")
    headers = {"Cache-Control": "private, max-age=31536000, immutable"}
    return FileResponse(path, media_type=storage.MEDIA_TYPES[suffix], headers=headers)


@router.get("/engine/{path:path}")
def engine_read(path: str, request: Request, user: CurrentUser, db: Db, which: Which = "published") -> dict[str, Any]:
    """The engine's own read-only answers: ``config``, ``eta``, ``param-docs``,
    ``video-models``, ``meli/config``, ``retusz/config``."""
    if path not in READ_PATHS:
        raise problem(404, "Nie ma takiego adresu.", "NOT_FOUND")
    params = {k: v for k, v in request.query_params.items() if k != "which"}
    answer = get_engine().read(path, params, catalogue.load(_version(db, which, user)))
    if answer.status >= 400:
        raise problem(answer.status, str(answer.data.get("error") or "Błąd serwera."), "ENGINE_ERROR")
    return answer.data
