"""Photos people send, and the files the engine makes."""

from __future__ import annotations

import os
import re
from pathlib import Path

from fastapi import APIRouter, Request, UploadFile
from fastapi.responses import FileResponse

from nano import storage
from nano.api.deps import CurrentUser, Db, problem
from nano.api.schemas import UploadOut
from nano.models import Upload
from nano.settings import get_settings

router = APIRouter(prefix="/api", tags=["files"])
# File names never get new content, so the browser may keep them for good.
_FOREVER = {"Cache-Control": "private, max-age=31536000, immutable"}


@router.post("/uploads", status_code=201)
def upload_photo(file: UploadFile, request: Request, user: CurrentUser, db: Db) -> UploadOut:
    limit = get_settings().max_upload_mb * 1024 * 1024
    data = file.file.read(limit + 1)
    if len(data) > limit:
        raise problem(413, f"Plik jest za duży — limit to {get_settings().max_upload_mb} MB.", "FILE_TOO_BIG")
    try:
        digest, path, width, height = storage.save_upload(data)
    except storage.BadImage as exc:
        raise problem(400, str(exc), "BAD_INPUT_IMAGE") from exc
    except OSError as exc:
        raise problem(507, "Na serwerze skończyło się miejsce na zdjęcia.", "DISK_FULL") from exc
    upload = Upload(
        sha256=digest,
        name=Path(file.filename or "zdjecie").name[:300],
        path=path,
        mime=storage.MEDIA_TYPES[Path(path).suffix],
        bytes=len(data),
        width=width,
        height=height,
        user_id=user.id,
    )
    db.add(upload)
    db.flush()
    return UploadOut.of(upload)


def _upload(db: Db, upload_id: str) -> tuple[Upload, Path]:
    upload = db.get(Upload, upload_id)
    path = storage.upload_path(upload.path) if upload else None
    if upload is None or path is None or not path.is_file():
        raise problem(404, "Tego zdjęcia już nie ma.", "NOT_FOUND")
    return upload, path


@router.get("/uploads/{upload_id}")
def get_upload(upload_id: str, db: Db) -> UploadOut:
    return UploadOut.of(_upload(db, upload_id)[0])


@router.get("/uploads/{upload_id}/file", response_class=FileResponse)
def get_upload_file(upload_id: str, db: Db) -> FileResponse:
    upload, path = _upload(db, upload_id)
    return FileResponse(path, media_type=upload.mime, headers=_FOREVER)


@router.get("/uploads/{upload_id}/thumb", response_class=FileResponse)
def get_upload_thumb(upload_id: str, db: Db, w: int = 480) -> FileResponse:
    upload, path = _upload(db, upload_id)
    return FileResponse(storage.thumbnail(path, upload.sha256, w), media_type="image/webp", headers=_FOREVER)


def _output(name: str) -> Path:
    path = storage.output_path(name)
    if path is None or path.suffix.lower() not in storage.MEDIA_TYPES:
        raise problem(404, "Tego pliku już nie ma.", "NOT_FOUND")
    return path


def safe_filename(name: str) -> str:
    """A file name every system accepts, Polish letters kept."""
    return re.sub(r"[^\w .()+-]+", "-", os.path.basename(name)).strip(" .-")[:150] or "plik"


@router.get("/outputs/{name}", response_class=FileResponse)
def get_output(name: str, download: str = "") -> FileResponse:
    """A render. ``?download=name.jpg`` makes the browser save it under that name."""
    path = _output(name)
    return FileResponse(
        path,
        media_type=storage.MEDIA_TYPES[path.suffix.lower()],
        headers=_FOREVER,
        filename=safe_filename(download) if download else None,
    )


@router.get("/outputs/{name}/thumb", response_class=FileResponse)
def get_output_thumb(name: str, w: int = 480) -> FileResponse:
    path = _output(name)
    if path.suffix.lower() in (".mp4", ".webm"):
        raise problem(404, "Film nie ma miniatury.", "NOT_FOUND")
    return FileResponse(storage.thumbnail(path, path.name, w), media_type="image/webp", headers=_FOREVER)
