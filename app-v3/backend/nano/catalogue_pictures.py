"""Pictures of the catalogue: which entry a file belongs to, and new ones.

The engine finds pictures by name (``boucle.jpg``, ``boucle-left.jpg``,
``dab-2.jpg``), so the names here must follow its rules. The files themselves
are stored by content (``snapshot.store_blob``); a version only lists them.
"""

from __future__ import annotations

import io
import re
from pathlib import Path
from typing import Any, Literal

from PIL import Image, ImageOps

from nano import storage
from nano.catalogue_shape import CatalogueError
from nano.engine import snapshot

MATERIAL_FOLDER, SCENE_FOLDER, MELI_FOLDER = "material-references", "scene-references", "meli-references"
VIEWS = {"macro": "", "left": "-left", "right": "-right", "behavior": "-behavior", "application": "-application"}
VIEW_ENDINGS = tuple(v for v in VIEWS.values() if v)
VIEW_NAMES = {
    "macro": "wzorzec faktury",
    "left": "lewy kąt",
    "right": "prawy kąt",
    "behavior": "zagięcie",
    "application": "materiał na meblu",
}
Area = Literal["materials", "backdrops", "scenes", "meli"]
MAX_MELI = 4  # the engine sends no more than four photos of a wood colour
MAX_BYTES, MIN_SIDE, MAX_SIDE = 20 * 1024 * 1024, 128, 2048


class PictureError(CatalogueError):
    """This picture cannot be used, or not here."""

    def __init__(self, message: str) -> None:
        super().__init__(message, "BAD_PICTURE", 400)


def _stem(name: str) -> str:
    return Path(name).stem


def _in_folder(files: dict[str, str], folder: str) -> list[str]:
    return [name for name in files if name.startswith(f"{folder}/")]


def material_file(material_id: str, view: str, files: dict[str, str]) -> str | None:
    wanted = f"{material_id}{VIEWS[view]}"
    return next((n for n in _in_folder(files, MATERIAL_FOLDER) if _stem(n) == wanted), None)


def meli_files(colour_id: str, files: dict[str, str]) -> dict[int, str]:
    """{1: "…/dab.jpg", 2: "…/dab-2.jpg"}, in the order the engine sends them."""
    found = {}
    for name in _in_folder(files, MELI_FOLDER):
        match = re.fullmatch(re.escape(colour_id) + r"(?:-(\d+))?", _stem(name))
        if match and colour_id:
            found[int(match.group(1) or 1)] = name
    return dict(sorted(found.items()))


def owner(name: str, payload: dict[str, Any]) -> tuple[str, str, str] | None:
    """(area, entry id, role) of a file, or None when no entry uses it."""
    folder = name.partition("/")[0]
    catalog = payload["catalog"]
    one = {name: ""}
    if folder == MATERIAL_FOLDER:
        for entry in catalog["materials"]:
            for view in VIEWS:
                if material_file(entry["id"], view, one):
                    return "materials", entry["id"], view
    elif folder == SCENE_FOLDER:
        for area, key in (("backdrops", "plate"), ("scenes", "photo")):
            for entry in catalog.get(area) or []:
                if entry.get(key) and f"{SCENE_FOLDER}/{entry[key]}" == name:
                    return area, entry["id"], key
    elif folder == MELI_FOLDER:
        for entry in payload["meli"]["colors"]:
            for number in meli_files(entry["id"], one):
                return "meli", entry["id"], str(number)
    return None


def used_files(payload: dict[str, Any], files: dict[str, str]) -> dict[str, str]:
    """Without the pictures of entries that were removed."""
    return {name: digest for name, digest in files.items() if owner(name, payload)}


def path_of(name: str) -> str:
    """Where the admin page shows this file, for a ``Problem``."""
    return {MATERIAL_FOLDER: "materials", SCENE_FOLDER: "backdrops", MELI_FOLDER: "meli"}[name.partition("/")[0]]


def prepare(data: bytes) -> bytes:
    """JPG up to 2048 px: enough for the models, 5-10 times smaller than a phone photo."""
    if len(data) > MAX_BYTES:
        raise PictureError("Zdjęcie może mieć najwyżej 20 MB.")
    try:
        _, width, height = storage.inspect_image(data)
    except storage.BadImage as exc:
        raise PictureError(str(exc)) from exc
    if min(width, height) < MIN_SIDE:
        raise PictureError(f"Zdjęcie musi mieć co najmniej {MIN_SIDE}×{MIN_SIDE} px.")
    with Image.open(io.BytesIO(data)) as source:
        image = ImageOps.exif_transpose(source)
        image.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
        if "A" in image.mode or "transparency" in image.info:
            image = image.convert("RGBA")
            white = Image.new("RGBA", image.size, "white")
            image = Image.alpha_composite(white, image)
        buffer = io.BytesIO()
        image.convert("RGB").save(buffer, "JPEG", quality=90, optimize=True)
    return buffer.getvalue()


def _entry(payload: dict[str, Any], area: Area, entry_id: str) -> dict[str, Any]:
    entries = payload["meli"]["colors"] if area == "meli" else payload["catalog"][area]
    entry = next((e for e in entries if e["id"] == entry_id), None)
    if entry is None:
        raise PictureError("Tej pozycji nie ma już w szkicu.")
    return entry


def _file_name(area: Area, entry_id: str, role: str, files: dict[str, str]) -> str:
    from nano.catalogue_check import ID, MELI_ID

    if not (MELI_ID if area == "meli" else ID).fullmatch(entry_id):
        raise PictureError("Najpierw popraw ID tej pozycji — nazwa pliku powstaje z ID.")
    if area == "materials" and role in VIEWS:
        if entry_id.endswith(VIEW_ENDINGS):
            raise PictureError("Najpierw popraw ID tkaniny: nie może kończyć się jak nazwa zdjęcia.")
        return f"{MATERIAL_FOLDER}/{entry_id}{VIEWS[role]}.jpg"
    if area == "backdrops":
        return f"{SCENE_FOLDER}/{entry_id}.jpg"
    if area == "scenes":
        return f"{SCENE_FOLDER}/{entry_id}.photo.jpg"
    if area == "meli":
        taken = meli_files(entry_id, files)
        number = int(role) if role.isdigit() else next(n for n in range(1, MAX_MELI + 2) if n not in taken)
        if not 1 <= number <= MAX_MELI and number not in taken:
            raise PictureError(f"Kolor może mieć najwyżej {MAX_MELI} zdjęcia.")
        return f"{MELI_FOLDER}/{entry_id}{'' if number == 1 else f'-{number}'}.jpg"
    raise PictureError("Nieznane miejsce na zdjęcie.")


def _current(area: Area, entry: dict[str, Any], role: str, files: dict[str, str]) -> str | None:
    if area == "materials":
        return material_file(entry["id"], role, files) if role in VIEWS else None
    if area == "meli":
        return meli_files(entry["id"], files).get(int(role)) if role.isdigit() else None
    name = entry.get("plate" if area == "backdrops" else "photo")
    return f"{SCENE_FOLDER}/{name}" if name else None


def put(
    payload: dict[str, Any], files: dict[str, str], area: Area, entry_id: str, role: str, data: bytes | None
) -> dict[str, str]:
    """Add, replace or (``data=None``) remove one picture. Changes ``payload`` when the
    entry names its picture; returns the new list of files."""
    entry = _entry(payload, area, entry_id)
    result = dict(files)
    old = _current(area, entry, role, files)
    if data is None:
        name = None
    else:
        name = _file_name(area, entry_id, role, files)
        digest = snapshot.store_blob(prepare(data))
    if old:
        result.pop(old, None)
    if name:
        result[name] = digest
    if area in ("backdrops", "scenes"):
        entry["plate" if area == "backdrops" else "photo"] = name.partition("/")[2] if name else None
        if old and old != name and old in files and owner(old, payload):
            result[old] = files[old]  # another entry shows the same picture
    return result
