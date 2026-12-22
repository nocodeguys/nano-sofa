"""Puts old photos into our history: one batch with one finished step per photo."""

from __future__ import annotations

import hashlib
import os
import shutil
import uuid
from datetime import timedelta
from pathlib import Path

import sqlalchemy as sa
from sqlalchemy.orm import Session

from nano import storage
from nano.db import session_scope
from nano.import_old.read import OldPhoto
from nano.models import DONE, Batch, Item, Step, StoredFile, Upload
from nano.settings import get_settings


def token_of(photo: OldPhoto) -> str:
    """Stands in ``Batch.client_token``, which is unique: no photo comes in twice."""
    return f"import-{hashlib.sha256(photo.stem.encode()).hexdigest()[:40]}"


def already_here(photos: list[OldPhoto]) -> set[str]:
    """Names of photos that an earlier import, or this app itself, already has."""
    tokens = {token_of(p): p.stem for p in photos}
    files = {f.name: p.stem for p in photos for f in p.files}
    with session_scope() as session:
        batches = session.scalars(sa.select(Batch.client_token).where(Batch.client_token.in_(tokens)))
        names = session.scalars(sa.select(StoredFile.name).where(StoredFile.name.in_(files)))
        return {tokens[str(t)] for t in batches} | {files[n] for n in names}


def add_photo(photo: OldPhoto) -> None:
    """Files first, then the rows in one transaction: an interrupted import can be repeated."""
    settings = get_settings()
    settings.outputs_dir.mkdir(parents=True, exist_ok=True)
    for path in photo.files:
        _copy(path, settings.outputs_dir / path.name)
    if photo.trace:  # the comparison page reads these
        _copy(photo.trace, settings.outputs_dir / "traces" / photo.trace.name)
    with session_scope() as session:
        original = _original(session, photo) if photo.original else None
        batch = Batch(
            kind=photo.kind,
            title=photo.title,
            settings={"imported": True, "cost_from": photo.cost_from, **photo.facts},
            client_token=token_of(photo),
            created_at=photo.created_at,
            updated_at=photo.created_at,
        )
        session.add(batch)
        session.flush()
        item = Item(
            batch_id=batch.id,
            position=1,
            name=photo.title or photo.stem,
            upload_id=original.id if original else None,
            params={"imported": True},
            created_at=photo.created_at,
        )
        session.add(item)
        session.flush()
        step = Step(
            batch_id=batch.id,
            item_id=item.id,
            action=photo.action,
            fields=photo.fields,
            files=[],
            status=DONE,
            attempts=1,
            starts=1,
            cost=round(photo.cost, 6),
            model=photo.model[:80],
            result=_result(photo),
            queued_at=photo.created_at,
            started_at=photo.created_at,
            finished_at=photo.created_at + timedelta(seconds=1),
        )
        session.add(step)
        session.flush()
        for path in photo.files:
            role = "import" if path == photo.result else "master"
            session.add(StoredFile(name=path.name, step_id=step.id, role=role, bytes=path.stat().st_size))


def _result(photo: OldPhoto) -> dict[str, object]:
    """Shaped like an answer of the engine, so every page can show it."""
    url = f"/api/outputs/{photo.result.name}"
    result: dict[str, object] = {
        "success": True,
        "generation_id": photo.generation_id,
        "model": photo.model,
        "resolution": photo.resolution,
        "cost": photo.cost,
        "format": photo.result.suffix.lstrip(".").lower(),
        "imported": True,
    }
    if photo.kind == "video":
        return result | {"video_url": url}
    if photo.master and photo.kind == "meli-scene":
        result["image_ref"] = photo.master.name
    return result | {"image_url": url}


def _original(session: Session, photo: OldPhoto) -> Upload | None:
    """The product photo; many renders share one, and it is stored once."""
    assert photo.original
    data = photo.original.read_bytes()
    known = session.scalar(sa.select(Upload).where(Upload.sha256 == storage.sha256(data)).limit(1))
    if known:
        return known
    try:
        digest, path, width, height = storage.save_upload(data)
    except storage.BadImage:
        return None
    upload = Upload(
        sha256=digest,
        name="oryginal" + Path(path).suffix,
        path=path,
        mime=storage.MEDIA_TYPES[Path(path).suffix],
        bytes=len(data),
        width=width,
        height=height,
        created_at=photo.created_at,
    )
    session.add(upload)
    session.flush()
    return upload


def _copy(source: Path, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    temp = target.with_name(f".{target.name}.{uuid.uuid4().hex[:8]}.tmp")
    shutil.copyfile(source, temp)
    os.replace(temp, target)
