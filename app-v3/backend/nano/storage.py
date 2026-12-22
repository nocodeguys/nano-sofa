"""Files on the shared disk: uploaded photos, renders and their small previews."""

from __future__ import annotations

import hashlib
import io
import os
import shutil
import threading
import uuid
from pathlib import Path

from PIL import Image, ImageOps

from nano.settings import get_settings

EXTENSIONS = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp", "MPO": ".jpg"}
MEDIA_TYPES = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
}
THUMB_SIZES = (240, 480, 960)
# A picture beyond this would need more memory than the worker has.
MAX_PIXELS = 60_000_000
# A big PNG takes 100 MB while it is made small, and a page of a batch asks for many at once.
_OPENING_PICTURES = threading.Semaphore(3)


class BadImage(ValueError):
    """The file is not a picture we accept; the text is for the user (Polish)."""


def write_atomic(target: Path, data: bytes) -> None:
    """The web app and the worker share the disk: never show a half-written file."""
    target.parent.mkdir(parents=True, exist_ok=True)
    temp = target.with_name(f".{target.name}.{uuid.uuid4().hex[:8]}.tmp")
    temp.write_bytes(data)
    os.replace(temp, target)


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def inspect_image(data: bytes) -> tuple[str, int, int]:
    """(extension, width, height) as the browser shows it, or BadImage."""
    try:
        with Image.open(io.BytesIO(data)) as image:
            extension = EXTENSIONS.get(image.format or "")
            width, height = image.size
            turned = False
            if usable := bool(extension) and width * height <= MAX_PIXELS:
                image.verify()
        if usable:  # opened again: verify() refuses a PNG whose EXIF was read before it
            with _OPENING_PICTURES, Image.open(io.BytesIO(data)) as image:
                turned = image.getexif().get(0x0112, 1) in (5, 6, 7, 8)
                if image.format != "PNG":  # verify() does not see that the end of a JPG is missing
                    image.draft("RGB", (240, 240))
                    image.load()
    except Exception as exc:
        raise BadImage("Nie udało się odczytać pliku jako zdjęcia.") from exc
    if not extension:
        raise BadImage("Obsługiwane formaty zdjęć: JPG, PNG i WEBP.")
    if width * height > MAX_PIXELS:
        raise BadImage("Zdjęcie jest za duże — limit to 60 megapikseli.")
    return (extension, height, width) if turned else (extension, width, height)


def save_upload(data: bytes) -> tuple[str, str, int, int]:
    """Store once per content → (sha256, path relative to uploads_dir, width, height)."""
    extension, width, height = inspect_image(data)
    digest = sha256(data)
    relative = f"{digest[:2]}/{digest}{extension}"
    target = get_settings().uploads_dir / relative
    if not target.is_file():
        write_atomic(target, data)
    return digest, relative, width, height


def upload_path(relative: str) -> Path:
    return get_settings().uploads_dir / relative


def output_path(name: str) -> Path | None:
    """A render by its bare name; None when missing or when the name leaves the folder."""
    folder = get_settings().outputs_dir.resolve()
    if not name or name != Path(name).name or name.startswith("."):
        return None
    candidate = (folder / name).resolve()
    return candidate if candidate.parent == folder and candidate.is_file() else None


def thumbnail(source: Path, key: str, size: int) -> Path:
    """A WEBP preview, made on first use. ``key`` names the picture for good."""
    size = min(THUMB_SIZES, key=lambda s: abs(s - size))
    target = get_settings().thumbs_dir / str(size) / f"{key}.webp"
    if target.is_file():
        return target
    with _OPENING_PICTURES, Image.open(source) as image:
        image.draft("RGB", (size * 2, size * 2))
        picture = ImageOps.exif_transpose(image)
        picture.thumbnail((size, size), Image.Resampling.LANCZOS)
        if picture.mode not in ("RGB", "RGBA"):
            picture = picture.convert("RGBA" if "A" in picture.mode or "transparency" in picture.info else "RGB")
        buffer = io.BytesIO()
        picture.save(buffer, "WEBP", quality=80, method=4)
    write_atomic(target, buffer.getvalue())
    return target


def drop_thumbnails(key: str) -> None:
    for size in THUMB_SIZES:
        (get_settings().thumbs_dir / str(size) / f"{key}.webp").unlink(missing_ok=True)


def disk_usage() -> dict[str, float]:
    folder = get_settings().data_dir
    folder.mkdir(parents=True, exist_ok=True)
    usage = shutil.disk_usage(folder)
    # used / (used + free): what `df` shows; blocks reserved for root count as taken.
    percent = 100 * usage.used / max(1, usage.used + usage.free)
    return {"total": usage.total, "free": usage.free, "percent": round(percent, 1)}


def folder_id() -> str:
    """A name written into the data folder once. The web app and the worker compare
    it: two different names mean two different folders, and no photo would arrive."""
    target = get_settings().data_dir / ".folder-id"
    if not target.is_file():
        temp = target.with_name(f".folder-id.{uuid.uuid4().hex[:8]}.tmp")
        temp.write_text(uuid.uuid4().hex)
        try:
            os.link(temp, target)  # fails when the other process was faster
        except FileExistsError:
            pass
        except OSError:  # a disk without hard links
            os.replace(temp, target)
        temp.unlink(missing_ok=True)
    return target.read_text().strip()


def make_folders() -> None:
    settings = get_settings()
    for folder in (
        settings.outputs_dir,
        settings.uploads_dir,
        settings.thumbs_dir,
        settings.catalogue_dir,
        settings.engine_dir,
    ):
        folder.mkdir(parents=True, exist_ok=True)
