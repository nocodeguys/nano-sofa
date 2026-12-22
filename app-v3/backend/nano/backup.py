"""Copies photos to an S3-type storage (Cloudflare R2, Hetzner, Backblaze …).

    python -m nano.backup --check      do the BACKUP_S3_… settings work?
    python -m nano.backup              copy now what is not copied yet
    python -m nano.backup --restore    bring missing files back from the storage

Copied every night: uploaded originals, finished photos and films, catalogue
pictures. Not copied: rejected and replaced photos, masks, middle steps, tests of
the catalogue. They are plain files with names a person can read:

    originals/2026-12/lozko-aria--<first 16 signs of its content hash>.jpg
    results/2026-12/meli-scene/nowa-kolekcja--<batch>/lozko-aria--<file name>.jpg
    catalogue/pictures/material-references/boucle--<hash>.jpg
    catalogue/versions/0003.json

The part after the last ``--`` never changes, so ``--restore`` finds a file even
after its batch was renamed. Nothing is ever deleted in the storage. The
database has its own backup (Coolify); restore that one first.
"""

from __future__ import annotations

import json
import logging
import sys
import unicodedata
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

import sqlalchemy as sa
from sqlalchemy.orm import Session, selectinload

from nano import cleanup, storage
from nano.backup_store import Store, StoreError
from nano.db import session_scope
from nano.engine import snapshot
from nano.models import (
    DONE,
    PUBLISHED,
    REJECTED,
    AppState,
    Batch,
    CatalogueVersion,
    Item,
    Step,
    StoredFile,
    Upload,
    now,
)
from nano.settings import get_settings

log = logging.getLogger("nano.backup")

# After this many failures in a row the storage itself is the problem.
GIVE_UP_AFTER = 3


@dataclass
class Copy:
    """One file to send."""

    path: Path
    key: str
    done: Callable[[Session], Any] | None = None  # notes in the database that it was sent


# -- names ------------------------------------------------------------------------
def plain(text: str, fallback: str = "bez-nazwy") -> str:
    """ "Łóżko Aria 160.jpg" → "lozko-aria-160": safe in every storage and on every computer."""
    text = unicodedata.normalize("NFKD", text.lower().replace("ł", "l"))
    text = "".join(c if c.isascii() and c.isalnum() else "-" for c in text if not unicodedata.combining(c))
    return "-".join(part for part in text.split("-") if part)[:80].strip("-") or fallback


def _month(at: datetime) -> str:
    return at.strftime("%Y-%m")


def _original_key(upload: Upload) -> str:
    name = plain(Path(upload.name).stem)
    return f"originals/{_month(upload.created_at)}/{name}--{upload.sha256[:16]}{Path(upload.path).suffix}"


def _result_key(step: Step, file: StoredFile) -> str:
    batch, item = step.batch, step.item
    title = plain(batch.title or batch.created_at.strftime("%d %H-%M"))
    name = plain(Path(item.name).stem if item.name else "zdjecie")
    return f"results/{_month(batch.created_at)}/{batch.kind}/{title}--{batch.id}/{name}--{file.name}"


def _picture_key(name: str, digest: str) -> str:
    folder, _, file = name.partition("/")
    return f"catalogue/pictures/{folder}/{plain(Path(file).stem)}--{digest[:16]}{Path(file).suffix.lower()}"


def _tail(key: str) -> str:
    return key.rsplit("--", 1)[-1]


# -- what waits to be copied ----------------------------------------------------------
def _stamp(table: type[Upload] | type[StoredFile], *condition: Any) -> Callable[[Session], Any]:
    return lambda session: session.execute(sa.update(table).where(*condition).values(backed_up_at=now()))


def _waiting_originals(session: Session) -> list[Copy]:
    rows = session.scalars(sa.select(Upload).where(Upload.backed_up_at.is_(None)).order_by(Upload.created_at))
    first: dict[str, Upload] = {}  # the same photo sent twice is one file
    for upload in rows:
        first.setdefault(upload.sha256, upload)
    return [
        Copy(storage.upload_path(u.path), _original_key(u), _stamp(Upload, Upload.sha256 == u.sha256))
        for u in first.values()
    ]


def _waiting_results(session: Session) -> list[Copy]:
    """Every photo the nightly clean-up also keeps. Most pages have no "accept" button,
    so a photo without a verdict is as good as an accepted one."""
    query = (
        sa.select(StoredFile, Step)
        .join(Step, Step.id == StoredFile.step_id)
        .join(Item, Item.id == Step.item_id)
        .join(Batch, Batch.id == Step.batch_id)
        .where(Item.verdict != REJECTED, Batch.kind != cleanup.TEST_KIND)
        .where(Step.status == DONE, Step.superseded.is_(False))
        .where(StoredFile.role.in_(("result", "import")), StoredFile.backed_up_at.is_(None))
        .where(StoredFile.deleted_at.is_(None))
        .options(selectinload(Step.batch), selectinload(Step.item).selectinload(Item.steps))
        .order_by(StoredFile.created_at)
    )
    folder = get_settings().outputs_dir
    return [
        Copy(folder / file.name, _result_key(step, file), _stamp(StoredFile, StoredFile.name == file.name))
        for file, step in session.execute(query)
        if step.id not in cleanup.middle_steps(step.item.steps)
    ]


def _catalogue_copies(session: Session) -> list[Copy]:
    """Every picture of every published version (the storage's own list says which are new)."""
    copies: dict[str, Copy] = {}
    for version in session.scalars(sa.select(CatalogueVersion).where(CatalogueVersion.status == PUBLISHED)):
        for name, digest in version.files.items():
            key = _picture_key(name, str(digest))
            copies[key] = Copy(snapshot.blob_path(str(digest)), key)
    return list(copies.values())


def _catalogue_texts(session: Session) -> dict[str, bytes]:
    texts = {}
    for version in session.scalars(sa.select(CatalogueVersion).where(CatalogueVersion.status == PUBLISHED)):
        body = {"id": version.id, "note": version.note, "payload": version.payload, "files": version.files}
        texts[f"catalogue/versions/{version.id:04}.json"] = json.dumps(body, ensure_ascii=False, indent=1).encode()
    return texts


# -- copy ------------------------------------------------------------------------------
def copy_new(store: Store) -> dict[str, Any]:
    """Send what is new → {"copied", "bytes", "waiting", "error"}."""
    there = store.list("catalogue/")
    with session_scope() as session:
        texts = {k: v for k, v in _catalogue_texts(session).items() if k not in there}
        copies = [c for c in _catalogue_copies(session) if c.key not in there]
        copies += _waiting_originals(session) + _waiting_results(session)
    copied = size = in_a_row = 0
    errors: list[str] = []
    for key, data in texts.items():
        store.put_bytes(key, data)
    for number, copy in enumerate(copies):
        if not copy.path.is_file():
            errors.append(f"{copy.path.name}: the file is missing on the server")
            continue
        try:
            store.put_file(copy.key, copy.path)
        except StoreError as exc:
            errors.append(str(exc))
            in_a_row += 1
            if in_a_row >= GIVE_UP_AFTER:
                return {"copied": copied, "bytes": size, "waiting": len(copies) - number, "error": errors[-1]}
            continue
        in_a_row = 0
        copied, size = copied + 1, size + copy.path.stat().st_size
        if copy.done:
            with session_scope() as session:
                copy.done(session)
    more = f" (and {len(errors) - 1} more)" if len(errors) > 1 else ""
    return {
        "copied": copied,
        "bytes": size,
        "waiting": len(copies) - copied,
        "error": errors[0] + more if errors else "",
    }


def run() -> dict[str, Any]:
    """Copy, and leave a note for ``/api/system`` and the account page."""
    note: dict[str, Any] = {"copied": 0, "bytes": 0, "waiting": 0, "error": ""}
    try:
        note = copy_new(Store.from_settings())
    except StoreError as exc:
        note["error"] = str(exc)
    except Exception as exc:
        log.exception("copy to the storage failed")
        note["error"] = f"unexpected error: {exc}"
    note |= {"ok": not note["error"], "error": note["error"][:500], "at": now().isoformat()}
    with session_scope() as session:
        before = session.get(AppState, "backup")
        note["last_ok"] = note["at"] if note["ok"] else (before.value.get("last_ok") if before else None)
        session.merge(AppState(key="backup", value=note, updated_at=now()))
    log.info("copy to the storage: %s files, error: %s", note["copied"], note["error"] or "none")
    return note


def nightly() -> None:
    if get_settings().backup_enabled:
        run()


# -- bring back -----------------------------------------------------------------------
def restore(store: Store) -> tuple[int, list[str]]:
    """Fetch files the database knows but the disk lost → (how many, names not in the storage)."""
    wanted: dict[str, tuple[Path, str]] = {}  # name's last part → (where it goes, content hash if known)
    with session_scope() as session:
        for upload in session.scalars(sa.select(Upload)):
            wanted[upload.sha256[:16] + Path(upload.path).suffix] = (storage.upload_path(upload.path), upload.sha256)
        never_copied = set()  # by its own notes; the copy of the database may be older than the one of the photos
        for file in session.scalars(sa.select(StoredFile).where(StoredFile.deleted_at.is_(None))):
            wanted[file.name] = (get_settings().outputs_dir / file.name, "")
            if file.backed_up_at is None:
                never_copied.add(file.name)
        for version in session.scalars(sa.select(CatalogueVersion)):
            for name, digest in version.files.items():
                wanted[_tail(_picture_key(name, str(digest)))] = (snapshot.blob_path(str(digest)), str(digest))
    missing = {tail: place for tail, place in wanted.items() if not place[0].is_file()}
    count = 0
    for key in store.list("") if missing else []:
        place = missing.get(_tail(key))
        if place is None:
            continue
        target, digest = place
        data = store.get(key)
        if digest and storage.sha256(data) != digest:
            log.warning("%s is damaged in the storage, skipped", key)
            continue
        storage.write_atomic(target, data)
        del missing[_tail(key)]
        count += 1
    return count, sorted(place[0].name for place in missing.values() if place[0].name not in never_copied)


def main() -> None:
    from nano.as_user import drop_root

    logging.basicConfig(level="WARNING")
    drop_root()
    storage.make_folders()
    if not get_settings().backup_enabled:
        print("The copy is switched off: BACKUP_S3_BUCKET, BACKUP_S3_ACCESS_KEY and BACKUP_S3_SECRET_KEY are empty.")
        sys.exit(1)
    try:
        store = Store.from_settings()
        if "--check" in sys.argv:
            store.check()
            print(f"OK: wrote, read and deleted a test file in {store.place}.")
        elif "--restore" in sys.argv:
            count, gone = restore(store)
            print(f"{count} missing files brought back.")
            if gone:
                print(f"{len(gone)} files are missing and are not in the storage:")
                print("\n".join(f"  {name}" for name in gone))
        else:
            note = run()
            print(f"{note['copied']} files copied ({note['bytes'] / 1e6:.1f} MB), {note['waiting']} still wait.")
            if note["error"]:
                raise StoreError(note["error"])
    except StoreError as exc:
        print(f"PROBLEM: {exc}")
        sys.exit(1)


if __name__ == "__main__":
    main()
