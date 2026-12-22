"""Putting a photographed bed into a photographed room, pixels first.

Used by the background step of Meli Tła (studio/meli_scene.py). Two things the
image model must not decide, both learned from the first real batch
(2026-12-22):

- **scale** — packshots show the bed at 54–58 % of the frame, on floor lines
  between 87 and 93 %. Against one background, whose size never changes, the
  same bed looked like different models. ``place_bed`` gives every bed of a set
  the same width, centre and floor line in a frame of the room's proportions;
- **geometry** — asked to paint the room around the bed, the model lengthened
  the legs down to its floor (by 1–8 % of the photo's height, in 5 of 10
  renders, and differently for the same packshot). ``shade_room`` therefore
  keeps the room photo itself and takes only the shadows from the answer.

Pure PIL / numpy: no I/O, no model calls.
"""

from __future__ import annotations

from typing import NamedTuple, Optional

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

from studio import nb3_client

FRAME_MARGIN = 0.02         # kept free around the bed, share of the frame
_CUT_MARGIN = 0.004         # closer to the packshot's edge the bed may be cut
_MAX_ENLARGE = 1.15         # the bed may grow this much, so a set shares one file size
_MIN_RUN = 0.005            # a row / column with less white is a stray speck
_RIM_PX = 2                 # rim of the bed (at ≤2K) that shows the old backdrop
_SHADOW_SEEN = 236          # below this (≈7 % darker) a shadow is visible


class Place(NamedTuple):
    """Where the bed goes, as shares of the frame."""

    width: float
    centre: float
    feet: float


def parse_place(raw: str) -> Optional[Place]:
    try:
        width, centre, feet = (float(v) for v in raw.split(","))
    except ValueError:
        return None
    if not (0.1 <= width <= 1 and 0 <= centre <= 1 and 0.3 <= feet <= 1):    # NaN fails too
        return None
    return Place(width, centre, feet)


def bed_box(mask: Image.Image) -> Optional[tuple[float, float, float, float]]:
    """The bed's box as shares of the frame, stray specks ignored. The page
    measures the same way (bedBox in meli-scene.jsx)."""
    white = np.asarray(mask.convert("L")) > 127
    height, width = white.shape
    columns = np.flatnonzero(white.sum(0) >= max(1, height * _MIN_RUN))
    rows = np.flatnonzero(white.sum(1) >= max(1, width * _MIN_RUN))
    if not len(columns) or not len(rows):
        return None
    return (columns[0] / width, rows[0] / height, (columns[-1] + 1) / width, (rows[-1] + 1) / height)


def _without_old_edge(photo: Image.Image, mask: Image.Image, size: tuple[int, int]) -> Image.Image:
    """``photo`` at ``size`` with the rim of the masked bed recoloured from just
    inside it: the packshot's backdrop shines through there and would frame
    every bar in white. The outline itself stays, so thin bars keep their
    thickness. The colours are worked out at the mask's (≤2K) size."""
    inside = mask.filter(ImageFilter.MinFilter(2 * _RIM_PX + 1))
    layer = photo.resize(mask.size, Image.BOX).convert("RGBA")
    layer.putalpha(inside)
    # RGBa is premultiplied: blurring it averages the inside's colour only.
    spread = layer.convert("RGBa").filter(ImageFilter.GaussianBlur(_RIM_PX * 1.5)).convert("RGBA")
    known = spread.getchannel("A").point(lambda v: 255 if v >= 24 else 0)
    # Keep the photo inside, and where a bar is too thin to have an inside.
    keep = ImageChops.lighter(inside, ImageChops.invert(known))
    return Image.composite(photo.resize(size, Image.LANCZOS), spread.convert("RGB").resize(size, Image.BILINEAR),
                           keep.resize(size, Image.BILINEAR))


def place_bed(photo: Image.Image, bed: Image.Image, room: Image.Image,
              place: Optional[Place] = None, max_edge: Optional[int] = None) -> tuple[Image.Image, Image.Image, bool]:
    """The packshot's bed standing in ``room``, whose proportions the frame
    takes. ``place`` is shared by the whole set; without one the bed keeps the
    place it has on its packshot. The bed keeps its shape and shrinks if it would
    not fit. The frame is as large as the packshot (at most ``max_edge``), smaller
    only if the bed would have to be enlarged noticeably.

    Returns (the pasted photo, the bed's mask at ≤2K, whether the bed touches
    the packshot's edge and so may have been cut off by it)."""
    x0, y0, x1, y1 = bed_box(bed)
    place = place or Place(x1 - x0, (x0 + x1) / 2, y1)
    ratio = room.width / room.height
    bed_w, bed_h = (x1 - x0) * photo.width, (y1 - y0) * photo.height
    # Below in units of the new frame's height.
    margin = FRAME_MARGIN
    feet = min(place.feet, 1 - margin)
    width = min(place.width * ratio, ratio - 2 * margin, (feet - margin) * bed_w / bed_h)
    centre = min(max(place.centre * ratio, margin + width / 2), ratio - margin - width / 2)
    height = min(min(max(photo.size), max_edge or max(photo.size)) / max(ratio, 1.0), _MAX_ENLARGE * bed_w / width)
    scale = width * height / bed_w
    frame = (max(1, round(ratio * height)), max(1, round(height)))
    size = (max(1, round(photo.width * scale)), max(1, round(photo.height * scale)))
    at = (round(centre * height - (x0 + x1) / 2 * size[0]), round(feet * height - y1 * size[1]))

    small = nb3_client.binarize_mask(bed, bed.size)
    cutout = _without_old_edge(photo.convert("RGB"), small, size)
    alpha = Image.new("L", frame, 0)
    alpha.paste(small.resize(size, Image.BILINEAR).filter(ImageFilter.GaussianBlur(0.7)), at)
    layer = Image.new("RGB", frame)
    layer.paste(cutout, at)
    canvas = Image.composite(layer, room.convert("RGB").resize(frame, Image.LANCZOS), alpha)

    edge = max(frame)
    mask_size = frame if edge <= nb3_client.MASK_EDIT_MAX_EDGE else tuple(
        max(1, round(v * nb3_client.MASK_EDIT_MAX_EDGE / edge)) for v in frame)
    mask = nb3_client.binarize_mask(alpha, mask_size)
    return canvas, mask, min(x0, y0, 1 - x1, 1 - y1) < _CUT_MARGIN


# ---------------------------------------------------------------------------
# Shadows
# ---------------------------------------------------------------------------
def _box_mean(a: np.ndarray, radius: int) -> np.ndarray:
    """Box blur, run twice (≈ gaussian), edges repeated."""
    n = 2 * radius + 1
    for _ in range(2):
        for axis in (0, 1):
            pad = [(0, 0), (0, 0)]
            pad[axis] = (radius + 1, radius)
            total = np.cumsum(np.pad(a, pad, mode="edge"), axis=axis, dtype=np.float64)
            a = (total[n:] - total[:-n]) / n if axis == 0 else (total[:, n:] - total[:, :-n]) / n
    return a


def shadow_map(canvas: Image.Image, answer: Image.Image, mask: Image.Image) -> Image.Image:
    """How much darker the model made the room around the bed: an "L" image at
    the mask's size, 255 = unchanged. Only darkening counts, so nothing the
    model painted lighter than the room (a longer pale leg) can come through."""
    size = mask.size
    gray = lambda image: np.asarray(image.convert("L").resize(size, Image.BOX), np.float32)  # noqa: E731
    before, after = gray(canvas), gray(answer)
    room = np.asarray(mask.filter(ImageFilter.MaxFilter(5))) < 128
    if not room.any():
        return Image.new("L", size, 255)
    weight = room.astype(np.float32)
    radius = max(1, round(max(size) / 700))
    share = _box_mean(weight, radius) + 1e-3
    before = _box_mean(before * weight, radius) / share
    after = _box_mean(after * weight, radius) / share
    # The answer may sit a few pixels off: compare with the darkest spot of the
    # room nearby, or every line of the floor and wallpaper would cast a ghost.
    reach = 2 * radius + 1
    darkest = np.asarray(Image.fromarray(before.clip(0, 255).astype(np.uint8)).filter(
        ImageFilter.MinFilter(reach)), np.float32)
    change = (after + 2) / (darkest + 2)
    tone = float(np.median(((after + 2) / (before + 2))[room]))       # overall exposure shift
    change = np.clip(change / max(tone, 0.5), 0.3, 1.0)
    # Noise below ~4 % is not a shadow; ease in up to 12 %.
    depth = 1 - change
    depth *= np.clip((depth - 0.04) / 0.08, 0, 1)
    # Shadows belong next to the bed.
    x0, y0, x1, y1 = bed_box(mask)
    reach_x, width, height = 0.18 * (x1 - x0), *size
    near = Image.new("L", size, 0)
    ImageDraw.Draw(near).rectangle(
        [(x0 - reach_x) * width, (y0 - 0.03) * height, (x1 + reach_x) * width, (y1 + 0.1) * height], fill=255)
    near = near.filter(ImageFilter.GaussianBlur(max(size) / 50))
    depth *= np.asarray(near, np.float32) / 255
    return Image.fromarray(np.round(255 * (1 - depth)).astype(np.uint8))


def shade_room(canvas: Image.Image, answer: Image.Image, mask: Image.Image) -> tuple[Image.Image, bool]:
    """``canvas`` (the bed pasted into the room photo) with the shadows of the
    model's ``answer``; every other pixel of room and bed stays as it is. Also
    returns whether the answer had any shadow worth the name."""
    shadow = shadow_map(canvas, answer, mask)
    dark = sum(shadow.histogram()[:_SHADOW_SEEN]) / (mask.width * mask.height)
    shadow = shadow.resize(canvas.size, Image.BICUBIC)
    shadow = ImageChops.lighter(shadow, mask.resize(canvas.size, Image.BILINEAR))    # never on the bed itself
    return ImageChops.multiply(canvas.convert("RGB"), Image.merge("RGB", (shadow,) * 3)), dark > 0.001
