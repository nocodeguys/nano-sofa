"""Catalogue versions: the published one, one shared draft, frozen test copies.

draft ──(test render)──> frozen "test" copy
  └──(publish)──> new published version ──(undo)──> a copy of an older one
"""

from __future__ import annotations

import copy
from typing import Any

import sqlalchemy as sa
from sqlalchemy.orm import Session

from nano.engine import snapshot
from nano.models import DRAFT, PUBLISHED, TEST, CatalogueVersion, User, now


def published(session: Session) -> CatalogueVersion:
    version = session.scalar(
        sa.select(CatalogueVersion)
        .where(CatalogueVersion.status == PUBLISHED)
        .order_by(CatalogueVersion.published_at.desc(), CatalogueVersion.id.desc())
        .limit(1)
    )
    if version is None:
        raise RuntimeError("the database has no published catalogue; run `python -m nano.migrate`")
    return version


def get(session: Session, version_id: int | None) -> CatalogueVersion:
    version = session.get(CatalogueVersion, version_id) if version_id else None
    return version or published(session)


def draft(session: Session) -> CatalogueVersion | None:
    return session.scalar(sa.select(CatalogueVersion).where(CatalogueVersion.status == DRAFT))


def load(version: CatalogueVersion) -> snapshot.Snapshot:
    """The version as the engine needs it (prompt tables + picture folders)."""
    return snapshot.load(version.payload, version.files)


def add_version(
    session: Session,
    *,
    payload: dict[str, Any],
    files: dict[str, str],
    status: str,
    user: User | None = None,
    note: str = "",
    base_id: int | None = None,
) -> CatalogueVersion:
    version = CatalogueVersion(
        status=status,
        payload=copy.deepcopy(payload),
        files=dict(files),
        author_id=user.id if user else None,
        note=note[:500],
        base_id=base_id,
        published_at=now() if status == PUBLISHED else None,
    )
    session.add(version)
    session.flush()
    return version


def freeze_for_test(session: Session, source: CatalogueVersion, user: User | None) -> CatalogueVersion:
    """A copy that later edits of the draft cannot change."""
    return add_version(
        session, payload=source.payload, files=source.files, status=TEST, user=user, base_id=source.base_id
    )


def seed(session: Session) -> bool:
    """Version 1 = the catalogue files in the code repository. Only once."""
    if session.scalar(
        sa.select(sa.func.count()).select_from(CatalogueVersion).where(CatalogueVersion.status == PUBLISHED)
    ):
        return False
    payload, files = snapshot.bundled()
    add_version(session, payload=payload, files=files, status=PUBLISHED, note="Katalog startowy")
    return True
