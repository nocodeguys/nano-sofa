"""Understands the old ``outputs`` folder. Reads only, knows nothing of our database.

What the old app wrote there:

    1766400000_<model>_<id8>.png      the lossless picture, facts in its PNG text
    1766400000_<model>_<id8>.jpg      the same picture for people (or .webp)
    1766400000_<model>_<id8>.raw.png  before the packshot correction (not a photo of its own)
    1766400000_<id8>_mask.png         a mask (not a photo)
    video_<model>_<id8>.mp4           a film, no facts inside
    traces/<id>.json                  prompt, settings and cost of a render
    costs.db                          the cost list; lived outside the folder in Docker
"""

from __future__ import annotations

import json
import re
import sqlite3
from collections import Counter
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from PIL import Image

PICTURES = (".jpg", ".jpeg", ".webp", ".png")
FILMS = (".mp4", ".webm")
NO_DATE = datetime.fromtimestamp(0, UTC)
_STAMP = re.compile(r"^(\d{10})_")
_EXIF_DESCRIPTION = 0x010E

# What a retouch or Meli Tła render was, by the "task" in its facts.
_ACTIONS = {
    "recolor": "retusz.recolor",
    "cutout": "retusz.cutout",
    "upscale": "retusz.upscale",
    "scene:background": "scene.background",
    "scene:fill": "scene.fill",
}
_ACTION_OF_KIND = {
    "studio": "studio.generate",
    "lab": "studio.generate",
    "editorial": "free.generate",
    "video": "video.generate",
    "meli": "meli.recolor",
    "retusz": "retusz.recolor",
    "meli-scene": "scene.background",
}


@dataclass
class OldPhoto:
    stem: str
    result: Path  # what people saw
    master: Path | None  # the lossless PNG beside it
    kind: str = "studio"
    action: str = "studio.generate"
    title: str = ""
    created_at: datetime = NO_DATE
    model: str = ""
    resolution: str = ""
    cost: float = 0.0
    cost_from: str = "unknown"  # "old records" | "price list" | "unknown"
    generation_id: str = ""
    fields: dict[str, str] = field(default_factory=dict)  # named like the form fields of the new app
    facts: dict[str, Any] = field(default_factory=dict)  # colour, fabric, prompt … for the history
    trace: Path | None = None
    original: Path | None = None  # the product photo it was made from, when it is still there

    @property
    def files(self) -> list[Path]:
        return [self.result] + ([self.master] if self.master else [])


@dataclass
class OldFolder:
    photos: list[OldPhoto] = field(default_factory=list)
    skipped: Counter[str] = field(default_factory=Counter)  # reason → how many files
    broken: list[tuple[str, str]] = field(default_factory=list)  # (file, why)
    cost_rows: int = 0
    cost_total: float = 0.0


def read_folder(folder: Path, costs: Path | None = None) -> OldFolder:
    found = OldFolder()
    rows = _cost_rows(costs or folder / "costs.db", found)
    traces = {p.stem: p for p in (folder / "traces").glob("*.json")}
    for stem, paths in sorted(_groups(folder, found).items()):
        photo = _photo(stem, paths, found)
        if photo is None:
            continue
        facts = _facts_inside(photo)
        if facts.get("task", "").split(":")[0] == "mask" or facts.get("task") == "scene:mask":
            found.skipped["masks"] += len(paths)
            continue
        _describe(photo, facts, rows, traces, folder)
        found.photos.append(photo)
    found.photos.sort(key=lambda p: p.created_at)
    return found


def _groups(folder: Path, found: OldFolder) -> dict[str, list[Path]]:
    """The files of one photo together, by their common name."""
    groups: dict[str, list[Path]] = {}
    for path in sorted(folder.iterdir()):
        if not path.is_file() or path.name.startswith("."):
            continue
        suffix = path.suffix.lower()
        if path.name.endswith("_mask.png"):
            found.skipped["masks"] += 1
        elif path.name.endswith(".raw.png"):
            found.skipped["pictures before correction"] += 1
        elif suffix in (*PICTURES, *FILMS):
            groups.setdefault(path.stem, []).append(path)
        elif not path.name.startswith("costs.db"):
            found.skipped["other files"] += 1
    return groups


def _photo(stem: str, paths: list[Path], found: OldFolder) -> OldPhoto | None:
    """The readable files of the group; None when nothing can be read."""
    good = []
    for path in paths:
        why = _why_broken(path)
        if why:
            found.broken.append((path.name, why))
        else:
            good.append(path)
    if not good:
        return None
    good.sort(key=lambda p: (*PICTURES, *FILMS).index(p.suffix.lower()))
    master = next((p for p in good if p.suffix.lower() == ".png"), None)
    return OldPhoto(stem=stem, result=good[0], master=None if master == good[0] else master)


def _why_broken(path: Path) -> str:
    try:
        if path.suffix.lower() in FILMS:
            with path.open("rb") as file:
                start = file.read(12)
            return "" if start[4:8] == b"ftyp" or start[:4] == b"\x1a\x45\xdf\xa3" else "not a film"
        with Image.open(path) as image:
            image.load()
        return ""
    except PermissionError:
        return "may not be read (owner)"
    except Exception as exc:
        return f"cannot be read as a picture ({type(exc).__name__})"


def _facts_inside(photo: OldPhoto) -> dict[str, str]:
    """What the picture says about itself, without the old ``nano_sofa_`` prefix."""
    for path in reversed(photo.files):  # the PNG knows more
        if path.suffix.lower() in FILMS:
            return {}
        with Image.open(path) as image:
            text = {k: str(v) for k, v in getattr(image, "text", {}).items() if k.startswith("nano_sofa_")}
            described = str(image.getexif().get(_EXIF_DESCRIPTION) or "")
        if text:
            facts = {k.removeprefix("nano_sofa_"): v for k, v in text.items()}
            return {**facts, "task": facts.get("retusz_task", "")}
        if described.startswith("nano-sofa {"):
            try:
                facts = json.loads(described.removeprefix("nano-sofa "))
            except ValueError:
                continue
            return {**{k: str(v) for k, v in facts.items()}, "prompt_summary": str(facts.get("summary", ""))}
    return {}


def _describe(
    photo: OldPhoto, facts: dict[str, str], rows: dict[str, dict[str, Any]], traces: dict[str, Path], folder: Path
) -> None:
    row = rows.get(facts.get("generation_id", "")) or rows.get(f"{photo.stem}.png") or {}
    photo.generation_id = facts.get("generation_id") or str(row.get("generation_id") or "")
    photo.trace = traces.get(photo.generation_id)
    trace = _json(photo.trace) if photo.trace else {}
    variant = trace.get("variant") or {}
    result = trace.get("result") or {}
    photo.model = facts.get("model") or str(row.get("model_id") or trace.get("model_id") or "") or _film_model(photo)
    photo.resolution = facts.get("resolution") or str(row.get("resolution") or trace.get("resolution") or "")
    photo.kind = _kind(photo, facts, trace)
    task = facts.get("task", "")
    photo.action = next((a for t, a in _ACTIONS.items() if task.startswith(t)), _ACTION_OF_KIND[photo.kind])
    photo.created_at = _date(photo, facts, row, trace)
    photo.cost, photo.cost_from = _cost(photo, row, result)
    photo.original = _original(trace, folder)

    def fact(name: str, in_trace: str, in_row: str = "") -> str:
        return str(facts.get(name) or variant.get(in_trace) or (row.get(in_row) if in_row else "") or "")

    product = fact("product", "product_name")
    summary = facts.get("prompt_summary") or str(row.get("prompt_summary") or "")
    colour = facts.get("wood_color") or fact("color", "color", "upholstery_color")
    photo.title = (product or _short(photo.kind, summary, colour))[:200]
    photo.fields = _filled(
        model=photo.model,
        res=photo.resolution,
        aspect=trace.get("aspect_ratio"),
        color=facts.get("wood_color_id") or fact("color_id", "color_id"),
        mat=fact("material_id", "material_id"),
        product_name=product,
        prompt=summary if photo.kind == "editorial" else "",
    )
    photo.facts = _filled(
        product=product,
        color=colour,
        material=fact("material", "material", "upholstery_material"),
        color_hex=fact("color_hex", "color_hex"),
        fabric_code=fact("fabric_code", "fabric_code"),
        camera_angle=fact("camera_angle", "camera_angle", "camera_angle"),
        task=task,
        summary=summary,
        prompt=trace.get("prompt"),
    )


def _short(kind: str, summary: str, colour: str) -> str:
    if kind == "studio":  # "beige | boucle | existing-legs | front | 1K" says less than the colour
        return colour or summary
    return summary or colour


def _filled(**values: Any) -> dict[str, str]:
    return {k: str(v) for k, v in values.items() if v}


def _kind(photo: OldPhoto, facts: dict[str, str], trace: dict[str, Any]) -> str:
    """The page that made it. The old app did not write it down everywhere."""
    if photo.result.suffix.lower() in FILMS:
        return "video"
    mode = facts.get("mode", "")
    if mode in ("meli", "retusz", "meli-scene"):
        return mode
    if facts.get("material") == "wood finish":  # Meli on Google's own models
        return "meli"
    other_engine = facts.get("engine", "") not in ("", "gemini", "google")
    if trace:
        roles = {str(r.get("role")) for r in trace.get("references") or []}
        product_photo = "base_product" in roles
    else:
        product_photo = not other_engine or "leg_id" in facts
    if not product_photo:
        return "editorial"
    return "lab" if other_engine else "studio"


def _date(photo: OldPhoto, facts: dict[str, str], row: dict[str, Any], trace: dict[str, Any]) -> datetime:
    named = _STAMP.match(photo.stem)
    for value in (facts.get("ts"), row.get("timestamp"), trace.get("created_at"), named and named.group(1)):
        try:
            return datetime.fromtimestamp(float(value or ""), UTC)
        except (TypeError, ValueError, OverflowError, OSError):
            continue
    return datetime.fromtimestamp(photo.result.stat().st_mtime, UTC)


def _cost(photo: OldPhoto, row: dict[str, Any], result: dict[str, Any]) -> tuple[float, str]:
    for value in (row.get("actual_cost"), result.get("actual_cost")):
        if isinstance(value, int | float) and value > 0:
            return float(value), "old records"
    from app.core.model_registry import registry

    model = registry.get(photo.model)
    price = model.price_per_image(photo.resolution or "1K") if model else 0.0
    return (price, "price list") if price else (0.0, "unknown")


def _film_model(photo: OldPhoto) -> str:
    """``video_31-fast_1a2b3c4d.mp4`` → the model the old app shortened to "31-fast"."""
    from app.core.video_generator import VIDEO_MODELS

    parts = photo.stem.split("_")
    if parts[0] != "video" or len(parts) != 3:
        return ""
    for model in VIDEO_MODELS:
        name = str(model["id"])
        if name.replace("veo-", "").replace("-generate-preview", "").replace(".", "") == parts[1]:
            return name
    return parts[1]


def _original(trace: dict[str, Any], folder: Path) -> Path | None:
    for reference in trace.get("references") or []:
        if reference.get("role") == "base_product":
            path = folder / "v2-uploads" / Path(str(reference.get("source") or "")).name
            return path if path.is_file() and path.suffix.lower() in PICTURES and not _why_broken(path) else None
    return None


def _json(path: Path) -> dict[str, Any]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _cost_rows(path: Path, found: OldFolder) -> dict[str, dict[str, Any]]:
    """Every render of the old cost list, by its id and by the name of its picture."""
    rows: dict[str, dict[str, Any]] = {}
    if not path.is_file():
        return rows
    try:
        for row in _select(path):
            rows[str(row["generation_id"])] = row
            if row.get("output_path"):
                rows[Path(str(row["output_path"])).name] = row
            found.cost_rows += 1
            found.cost_total += float(row.get("actual_cost") or 0)
    except sqlite3.Error as exc:
        found.broken.append((path.name, f"cost list cannot be read ({exc})"))
    return rows


def _select(path: Path) -> Iterator[dict[str, Any]]:
    # "immutable": SQLite must not put its own files beside the source
    connection = sqlite3.connect(f"{path.resolve().as_uri()}?mode=ro&immutable=1", uri=True)
    try:
        connection.row_factory = sqlite3.Row
        for row in connection.execute("select * from generations"):
            yield dict(row)
    finally:
        connection.close()
