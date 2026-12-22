"""Where the bed stands in the new room: shares of the frame, one place for the batch.

The engine puts one bed at a given place (``studio/bed_placement.py``). Here is what
concerns the whole set: the automatic place, and the width at which every bed fits.
The page repeats ``width_limit`` for its sliders (``pages/meli-scene/place.ts``).
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from statistics import median_high
from typing import TYPE_CHECKING

from PIL import Image
from pydantic import BaseModel, Field

from nano import storage

if TYPE_CHECKING:
    from nano.kinds.scene_settings import SceneSettings

MARGIN = 0.02  # kept free around the bed (FRAME_MARGIN of the engine)
FEET = 0.95  # the automatic floor line: in front of the wall on interior photos
# Closer than this nobody sees a difference; one notch of a slider is 0.005.
SAME = 0.004


class SceneBed(BaseModel):
    """The bed's box on its packshot (shares of the frame) and its real proportions."""

    x0: float
    y0: float
    x1: float
    y1: float
    aspect: float


class ScenePlace(BaseModel):
    width: float = Field(ge=0.1, le=1)
    centre: float = Field(ge=0, le=1)
    feet: float = Field(ge=0.3, le=1)

    @classmethod
    def of_bed(cls, bed: SceneBed) -> ScenePlace:
        return cls(
            width=_clamp(bed.x1 - bed.x0, 0.1, 1),
            centre=_clamp((bed.x0 + bed.x1) / 2, 0, 1),
            feet=_clamp(bed.y1, 0.5, 1 - MARGIN),
        )


def _clamp(value: float, low: float, high: float) -> float:
    return min(max(value, low), high)


def text(place: ScenePlace) -> str:
    """The engine's ``place`` field."""
    return f"{place.width:.4f},{place.centre:.4f},{place.feet:.4f}"


def same_place(one: str, other: str) -> bool:
    if not one or not other:
        return one == other
    pairs = zip(one.split(","), other.split(","), strict=True)
    return all(abs(float(a) - float(b)) <= SAME for a, b in pairs)


def measure(mask: tuple[str, str] | None, width: int, height: int) -> SceneBed | None:
    """The bed on a mask file (path, lasting name) of a photo this large; None = no bed to see."""
    box = _box(*mask) if mask else None
    if box is None:
        return None
    x0, y0, x1, y1 = box
    return SceneBed(x0=x0, y0=y0, x1=x1, y1=y1, aspect=(x1 - x0) * width / ((y1 - y0) * height))


@lru_cache(maxsize=5000)
def _box(path: str, name: str) -> tuple[float, float, float, float] | None:
    from studio import bed_placement, nb3_client

    # The small preview is precise enough, and the page asks for it anyway.
    with Image.open(storage.thumbnail(Path(path), name, 480)) as image:
        box = bed_placement.bed_box(nb3_client.binarize_mask(image, image.size))
    return (float(box[0]), float(box[1]), float(box[2]), float(box[3])) if box else None


def width_limit(beds: list[SceneBed], ratio: float, feet: float) -> float:
    """The width at which every bed fits. The engine would shrink a single bed that
    does not, and it would no longer match the others."""
    return min([1 - 2 * MARGIN / ratio, *((feet - MARGIN) * bed.aspect / ratio for bed in beds)])


def automatic(beds: list[SceneBed]) -> ScenePlace:
    """The middle of how the beds stand on their packshots."""
    return ScenePlace(
        width=_clamp(median_high([b.x1 - b.x0 for b in beds]), 0.1, 1),
        centre=median_high([(b.x0 + b.x1) / 2 for b in beds]),
        feet=min(1 - MARGIN, max(FEET, median_high([b.y1 for b in beds]))),
    )


def common_place(settings: SceneSettings, beds: list[SceneBed], pattern: ScenePlace | None) -> ScenePlace | None:
    """The place of the batch now, narrowed so that every bed fits."""
    if settings.background is None or not beds:
        return None
    wanted = settings.place or (pattern if settings.place_from == "pattern" else None) or automatic(beds)
    limit = width_limit(beds, settings.background.width / settings.background.height, wanted.feet)
    return wanted.model_copy(update={"width": max(0.1, min(wanted.width, limit))})
