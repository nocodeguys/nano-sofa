"""Catalogue versions: the published one, one shared draft, frozen test copies.

draft ──(test render)──> frozen "test" copy
  └──(publish)──> new published version ──(undo)──> a copy of an older one

The draft is shared by all administrators. Every change names the ``revision`` it
was made from, so nobody overwrites what somebody else saved in the meantime.
"""

from __future__ import annotations

import copy
from typing import Any

import sqlalchemy as sa
from sqlalchemy.orm import Session

from nano import catalogue_check, catalogue_diff, catalogue_pictures
from nano.catalogue_shape import CatalogueError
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
    checked = _usable(source.payload, source.files, "Szkic ma błędy, więc nie da się z nim zrobić zdjęcia")
    return add_version(
        session, payload=checked.payload, files=checked.files, status=TEST, user=user, base_id=source.base_id
    )


def _usable(payload: dict[str, Any], files: dict[str, str], refusal: str) -> catalogue_check.Checked:
    checked = catalogue_check.check(payload, files)
    catalogue_check.check_engine(checked)
    if checked.errors:
        first = checked.errors[0]
        raise CatalogueError(f"{refusal}. {first.where} — {first.message}.", "CATALOGUE_INVALID", 422)
    return checked


# -- the draft -------------------------------------------------------------------
def _take_turns(session: Session) -> None:
    """One change of the catalogue at a time, until the end of the transaction."""
    session.execute(sa.text("select pg_advisory_xact_lock(hashtextextended('catalogue', 0))"))
    session.expire_all()


def _draft_at(session: Session, revision: int) -> CatalogueVersion | None:
    """The draft as the page knows it; revision 0 = the page saw no draft."""
    _take_turns(session)
    version = draft(session)
    if version is None and revision:
        raise CatalogueError(
            "Szkic został w międzyczasie opublikowany albo odrzucony. Wczytaj obecną wersję.", "CATALOGUE_CONFLICT"
        )
    if version is not None and version.revision != revision:
        who = (version.author.name or version.author.email) if version.author else "ktoś inny"
        raise CatalogueError(
            f"Szkic zmienił się w międzyczasie (ostatni zapis: {who}). Twoja ostatnia zmiana nie jest zapisana.",
            "CATALOGUE_CONFLICT",
        )
    return version


def _store_draft(
    session: Session, version: CatalogueVersion | None, payload: dict[str, Any], files: dict[str, str], user: User
) -> CatalogueVersion:
    if version is None:
        base = published(session).id
        return add_version(session, payload=payload, files=files, status=DRAFT, user=user, base_id=base)
    version.payload, version.files = payload, files
    version.author_id, version.revision = user.id, version.revision + 1
    session.flush()
    session.expire(version, ["author"])
    return version


def save_draft(session: Session, *, payload: dict[str, Any], revision: int, user: User) -> CatalogueVersion:
    version = _draft_at(session, revision)
    files = (version or published(session)).files
    return _store_draft(session, version, payload, catalogue_pictures.used_files(payload, files), user)


def set_picture(
    session: Session,
    *,
    area: catalogue_pictures.Area,
    entry_id: str,
    role: str,
    data: bytes | None,
    revision: int,
    user: User,
) -> CatalogueVersion:
    """Add, replace or (``data=None``) remove one picture of the draft."""
    version = _draft_at(session, revision)
    source = version or published(session)
    payload = copy.deepcopy(source.payload)
    files = catalogue_pictures.put(payload, source.files, area, entry_id, role, data)
    return _store_draft(session, version, payload, files, user)


def discard_draft(session: Session, revision: int) -> None:
    version = _draft_at(session, revision)
    if version is not None:
        session.delete(version)
        session.flush()


def edit_again(session: Session, version_id: int, user: User) -> CatalogueVersion:
    """Start a draft from an older version, e.g. to correct one that was just undone."""
    _take_turns(session)
    if draft(session) is not None:
        raise CatalogueError("Najpierw opublikuj albo odrzuć obecny szkic.", "DRAFT_EXISTS")
    source = _old_version(session, version_id)
    return _store_draft(session, None, copy.deepcopy(source.payload), dict(source.files), user)


# -- publishing ------------------------------------------------------------------
def _same(version: CatalogueVersion, payload: dict[str, Any], files: dict[str, str]) -> bool:
    return not catalogue_diff.changes(version.payload, version.files, payload, files)


def publish(session: Session, *, revision: int, note: str, user: User) -> CatalogueVersion:
    """From the next order on everybody renders with this version."""
    version = _draft_at(session, revision)
    present = published(session)
    if version is None:
        raise CatalogueError("Nie ma szkicu do opublikowania.", "NO_DRAFT")
    checked = _usable(version.payload, version.files, "Popraw błędy przed publikacją")
    if _same(present, checked.payload, checked.files):
        raise CatalogueError("Szkic niczym nie różni się od obecnej wersji.", "NO_CHANGES")
    session.delete(version)
    session.flush()
    return add_version(
        session,
        payload=checked.payload,
        files=checked.files,
        status=PUBLISHED,
        user=user,
        note=note.strip(),
        base_id=present.id,
    )


def _old_version(session: Session, version_id: int) -> CatalogueVersion:
    version = session.get(CatalogueVersion, version_id)
    if version is None or version.status != PUBLISHED:
        raise CatalogueError("Nie ma takiej wersji katalogu.", "NOT_FOUND", 404)
    return version


def restore(session: Session, version_id: int, *, current_id: int, user: User) -> CatalogueVersion:
    """Undo: publish a copy of an older version. ``current_id`` = the version the person
    wants to replace, so an undo never removes something published after it."""
    _take_turns(session)
    source, present = _old_version(session, version_id), published(session)
    if present.id != current_id:
        raise CatalogueError(
            "Ktoś w międzyczasie opublikował nowszą wersję. Sprawdź historię i spróbuj ponownie.",
            "CATALOGUE_CONFLICT",
        )
    if _same(present, source.payload, source.files):
        raise CatalogueError("Ta wersja jest taka sama jak obecna.", "NO_CHANGES")
    checked = _usable(source.payload, source.files, "Tej wersji nie da się już użyć")
    return add_version(
        session,
        payload=checked.payload,
        files=checked.files,
        status=PUBLISHED,
        user=user,
        note=f"Przywrócono wersję {source.id}",
        base_id=source.id,
    )


def history(session: Session, limit: int, before: int | None = None) -> list[CatalogueVersion]:
    """Published versions, newest first."""
    query = sa.select(CatalogueVersion).where(CatalogueVersion.status == PUBLISHED)
    if before is not None:
        query = query.where(CatalogueVersion.id < before)
    return list(session.scalars(query.order_by(CatalogueVersion.id.desc()).limit(limit)))


def seed(session: Session) -> bool:
    """Version 1 = the catalogue files in the code repository. Only once."""
    if session.scalar(
        sa.select(sa.func.count()).select_from(CatalogueVersion).where(CatalogueVersion.status == PUBLISHED)
    ):
        return False
    payload, files = snapshot.bundled()
    add_version(session, payload=payload, files=files, status=PUBLISHED, note="Katalog startowy")
    return True
