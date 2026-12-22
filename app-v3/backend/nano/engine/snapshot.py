"""One catalogue as the engine needs it: the prompt tables and the picture folders.

A snapshot never changes. Every job runs inside the snapshot of its own batch
(``use``), so publishing a new catalogue cannot touch a batch that is running.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from typing import Any

from nano.settings import REPO_ROOT, get_settings

OLD_APP = REPO_ROOT / "app-v2"
# Folder inside a catalogue version → where the code repository keeps the starting files.
PICTURE_FOLDERS = {
    "material-references": OLD_APP / "material-references",
    "scene-references": OLD_APP / "scene-references",
    "meli-references": OLD_APP / "meli" / "references",
}


@dataclass(frozen=True)
class Snapshot:
    folder: Path  # holds palette.json and the PICTURE_FOLDERS
    payload: dict[str, Any]
    tables: dict[str, dict[str, Any]] = field(default_factory=dict)  # filled by the adapter


_current: ContextVar[Snapshot | None] = ContextVar("catalogue_snapshot", default=None)
_default: list[Snapshot] = []  # what code outside any job sees (start-up, tests)


def current() -> Snapshot:
    snapshot = _current.get() or (_default[0] if _default else None)
    if snapshot is None:
        raise RuntimeError("no catalogue snapshot is active")
    return snapshot


def set_default(snapshot: Snapshot) -> None:
    _default[:] = [snapshot]


@contextmanager
def use(snapshot: Snapshot) -> Iterator[None]:
    token = _current.set(snapshot)
    try:
        yield
    finally:
        _current.reset(token)


def blob_path(digest: str) -> Path:
    return get_settings().catalogue_dir / "blobs" / digest[:2] / digest


def store_blob(data: bytes) -> str:
    from nano.storage import sha256, write_atomic

    digest = sha256(data)
    target = blob_path(digest)
    if not target.is_file():
        write_atomic(target, data)
    return digest


def bundled() -> tuple[dict[str, Any], dict[str, str]]:
    """(payload, files) made from the catalogue files of the code repository."""
    models = json.loads((OLD_APP / "models.json").read_text(encoding="utf-8"))
    payload = {
        "catalog": json.loads((OLD_APP / "catalog.json").read_text(encoding="utf-8")),
        "meli": json.loads((OLD_APP / "meli" / "palette.json").read_text(encoding="utf-8")),
        "default_models": dict(models["defaults"]),
    }
    files: dict[str, str] = {}
    for name, folder in PICTURE_FOLDERS.items():
        for path in sorted(folder.iterdir()) if folder.is_dir() else []:
            if path.is_file() and path.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp"):
                files[f"{name}/{path.name}"] = store_blob(path.read_bytes())
    return payload, files


def _key(payload: dict[str, Any], files: dict[str, str]) -> str:
    text = json.dumps([payload, files], sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(text.encode()).hexdigest()[:32]


def _write_folder(key: str, payload: dict[str, Any], files: dict[str, str]) -> Path:
    """Lay the version out as real files. Built aside and moved in one go, because
    the web app and the worker may do it at the same moment."""
    target = get_settings().catalogue_dir / "versions" / key
    if (target / "ready").is_file():
        return target
    temp = target.with_name(f".{key}.{os.getpid()}.tmp")
    shutil.rmtree(temp, ignore_errors=True)
    for name in PICTURE_FOLDERS:
        (temp / name).mkdir(parents=True)
    for relative, digest in files.items():
        folder, _, name = relative.partition("/")
        if folder not in PICTURE_FOLDERS or name != Path(name).name:
            raise ValueError(f"bad catalogue file name: {relative!r}")
        source = blob_path(digest)
        try:
            os.link(source, temp / folder / name)
        except OSError:  # a disk without hard links
            shutil.copyfile(source, temp / folder / name)
    (temp / "palette.json").write_text(json.dumps(payload["meli"], ensure_ascii=False), encoding="utf-8")
    (temp / "ready").write_text("1")
    try:
        os.replace(temp, target)
    except OSError:  # the other process was faster
        shutil.rmtree(temp, ignore_errors=True)
        if not (target / "ready").is_file():
            raise
    return target


@lru_cache(maxsize=16)
def _load(key: str, payload_json: str, files_json: str) -> Snapshot:
    payload, files = json.loads(payload_json), json.loads(files_json)
    return Snapshot(folder=_write_folder(key, payload, files), payload=payload)


def load(payload: dict[str, Any], files: dict[str, str]) -> Snapshot:
    """The snapshot of a catalogue version; the last 16 stay in memory."""
    return _load(
        _key(payload, files),
        json.dumps(payload, sort_keys=False, ensure_ascii=False),
        json.dumps(files, sort_keys=True),
    )
