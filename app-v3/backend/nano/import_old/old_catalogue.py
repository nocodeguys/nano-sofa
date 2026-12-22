"""The catalogue the old site was using: ``catalog/catalog.json`` + its fabric photos."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import sqlalchemy as sa

from nano import catalogue
from nano.db import session_scope
from nano.engine import snapshot
from nano.models import PUBLISHED, CatalogueVersion
from nano.storage import sha256

FABRICS = "material-references"


def import_catalogue(folder: Path, *, dry_run: bool, replace: bool) -> str:
    """Publish it as a new version when it differs → one sentence for the summary."""
    source = folder / "catalog" / "catalog.json"
    if not source.is_file():
        return "no catalogue in this folder, nothing changed."
    try:
        old = json.loads(source.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        return f"SKIPPED, catalog.json cannot be read ({exc})."
    pictures = {f"{FABRICS}/{p.name}": p.read_bytes() for p in _pictures(folder / "catalog" / FABRICS)}
    digests = {name: sha256(data) for name, data in pictures.items()}
    with session_scope() as session:
        versions = session.scalars(sa.select(CatalogueVersion).where(CatalogueVersion.status == PUBLISHED)).all()
        if any(v.payload["catalog"] == old and _fabrics(v.files) == digests for v in versions):
            return "the same as one that is already here, nothing changed."
        if len(versions) > 1 and not replace:
            return (
                "NOT imported, because somebody already published changes in the new app. "
                "To put the old one on top of them, repeat the command with --replace-catalogue."
            )
        now_published = catalogue.published(session)
        payload = {**now_published.payload, "catalog": old}
        files = {k: v for k, v in now_published.files.items() if not k.startswith(f"{FABRICS}/")} | digests
        problem = "" if dry_run else _try(payload, files, pictures)
        if problem:
            return f"SKIPPED, the engine cannot use it ({problem})."
        count = f"{len(old.get('materials', []))} fabrics, {len(digests)} pictures"
        if dry_run:
            return f"would be published as a new version ({count})."
        version = catalogue.add_version(
            session, payload=payload, files=files, status=PUBLISHED, note="Katalog ze starej aplikacji"
        )
        return f"published as version {version.id} ({count}). The Katalog page can go back to the former one."


def _pictures(folder: Path) -> list[Path]:
    files = sorted(folder.iterdir()) if folder.is_dir() else []
    return [p for p in files if p.is_file() and p.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp")]


def _fabrics(files: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in files.items() if k.startswith(f"{FABRICS}/")}


def _try(payload: dict[str, Any], files: dict[str, str], pictures: dict[str, bytes]) -> str:
    """Load it the way a render would, before anybody depends on it."""
    from nano.engine.adapter import get_engine

    try:
        for data in pictures.values():
            snapshot.store_blob(data)
        get_engine().prepare(snapshot.load(payload, files))
    except Exception as exc:
        return f"{type(exc).__name__}: {exc}"
    return ""
