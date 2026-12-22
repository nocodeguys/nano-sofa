"""Meli Tła — a set of wooden-bed packshots moved into one setting (Lab, /meli-scene).

The page runs three steps over a whole folder, one request per photo, all on
Nano Banana 3 with the user's own Google key (see studio/retusz.py, whose mask
and compositing helpers this module reuses):

- ``/api/meli-scene/mask``       — the bed (white) against everything else;
- ``/api/meli-scene/background`` — a hard-mask edit of everything BUT the bed:
  the user's background photo is redrawn around it. The bed's original pixels
  are laid back over the answer at the photo's full resolution, so the product
  never changes. An optional placement photo (a bed standing in a room) sets
  where the bed stands: the packshot's bed is scaled and moved, never redrawn,
  into that photo's frame before the edit (``place_bed``);
- ``/api/meli-scene/fill``       — a mattress, bedding and / or plush toys put
  into the bed, each optionally from the user's product photo and arranged like
  on a second photo (bedding, toys). The new things overlap the frame, so the bed's own pixels
  cannot be locked here: the edit is confined to a box around the bed instead.
"""

from __future__ import annotations

import asyncio
import io
from typing import Optional

from fastapi import APIRouter, File, Form, UploadFile
from PIL import Image, ImageChops, ImageOps

from app.core.model_registry import registry
from studio import nb3_client, retusz
from studio.errors import _validation_error
from studio.media import _parse_quality

router = APIRouter()

# The editable background reaches this far (px of the ≤2K edit) into the bed's
# edge: it swallows the thin fringe of the old background around the wood.
_EDGE_PX = 2
# The answer is laid over the original; a different proportion would shift it.
_RATIO_TOLERANCE = 0.02
_REF_MAX_EDGE = 2048
# Fill box around the bed: toys and pillows may stick out above the frame.
_FILL_MARGIN = 0.04
_FILL_MARGIN_TOP = 0.12

# Placement: the bed keeps at least this share of the frame free around it, and
# touching this close to the packshot's edge it may be cut off by it.
_FRAME_MARGIN = 0.02
_CUT_MARGIN = 0.004
_EMPTY = (232, 232, 232)      # around the moved bed, all of it repainted

FILL_ITEMS = {
    "mattress": "a mattress that fits the inside of the bed frame exactly and lies flat on its slats",
    "bedding": "bedding on a made bed: a pillow at the headboard end and a neatly laid duvet",
    "plush": "a few plush toys sitting naturally on the bed",
}
# With an arrangement photo the wording above must not fix a number or a pose.
_LAYOUT_NOUNS = {"bedding": "bedding", "plush": "plush toys"}


# ---------------------------------------------------------------------------
# Prompts (English — the UI is Polish, prompts are not)
# ---------------------------------------------------------------------------
def build_bed_mask_prompt() -> str:
    return (
        "Create a segmentation mask of this product photograph of a wooden bed. Output an "
        "image with exactly the same framing and proportions as the input in which every "
        "pixel of the bed itself — posts, rails, headboard, footboard, guard rails, roof or "
        "canopy beams, slats, legs, and a mattress, bedding or drawer if the bed has one — is "
        "pure white (#FFFFFF), and everything else is pure black (#000000): the wall, floor, "
        "rug, decor and cast shadows. Openings between bars, rails, slats and beams through "
        "which the background is visible are black. Clean, hard edges that follow the real "
        "outline, thin bars included; no grey, no gradients, no outlines, no text."
    )


def _note(note: str) -> list[str]:
    note = " ".join((note or "").split())[:400]
    return [f"Additional instruction: {note}"] if note else []


def build_background_prompt(note: str = "", *, placement: bool = False) -> str:
    """Images in the turn: 1 = packshot, 2 = mask, 3 = the background photo and,
    with ``placement``, 4 = a photo of how a bed stands in a room."""
    placed = [
        "The flat grey around the bed is empty space: fill it with the setting right up to "
        "every edge of the frame.",
        "PLACEMENT (image 4, the last photograph): it shows how the bed has to stand in the "
        "room. Arrange the setting around the bed the same way: the same side of the bed "
        "against or facing the wall, the same distance from the wall, corner and window, the "
        "same amount of floor in front of it, the same neighbouring furniture positions where "
        "the setting has such furniture. Take only this placement from image 4: how the place "
        "looks comes from image 3, and the bed, bedding and toys of image 4 must not appear. "
        "The bed of the base photograph is the only bed in the result.",
    ] if placement else []
    return "\n".join([
        "Replace the background of this product photograph of a wooden bed. The base image is "
        "the photograph to edit; the mask marks the only area you may change (white): "
        "everything around the bed and everything visible through its openings.",
        "NEW BACKGROUND (image 3, the photograph right after the mask): put the bed into that "
        "setting. Keep the setting recognisable as the same place: the same wall, floor, "
        "materials, colours, decor and light. Redraw it in the base photograph's own camera "
        "height, perspective and scale, so that the bed stands flat on the floor of the "
        "setting. If image 3 shows furniture where the bed has to stand, leave it out.",
        *placed,
        "Cast soft, natural contact shadows from the bed onto the floor and wall, following "
        "the light of the setting; remove the shadows of the old background.",
        "The bed stays exactly as photographed: same position, size, shape, wood colour and "
        "grain. Do not add a mattress, bedding, toys or anything else in or on the bed, and "
        "no text.",
        *_note(note),
    ])


def _layout_clause(item: str, slot: int, has_product: bool) -> str:
    """How the item lies, taken from a photo of it in some other (styled) bed."""
    noun = _LAYOUT_NOUNS[item]
    count = "the same number of pieces, "
    if not has_product:
        look = f"Take the look of the {noun} from it as well"
    else:
        look = "Take only the arrangement from it, not the look"
        if item == "plush":
            # One toy on the product photo, three in the styled bed → one toy.
            count = ""
            look += "; if it shows more toys than that, leave the remaining places empty"
    return (f" Arrange the {noun} as image {slot} shows: {count}the same places in the bed "
            "(which end, which side, on or against what), the same poses, overlaps, folds and "
            f"size relative to the bed. {look}. Ignore everything else in that photograph: "
            "other items, its bed frame, room, camera angle and light. Redraw the arrangement "
            "in the base photograph's own perspective.")


def build_fill_prompt(items: list[str], slots: dict[str, int], note: str = "",
                      layouts: Optional[dict[str, int]] = None) -> str:
    """Images in the turn: 1 = photo, 2 = mask, then per item its product photo
    (``slots``: item → image number) and its arrangement photo (``layouts``)."""
    layouts = layouts or {}
    parts = [
        "Furnish the wooden bed in this photograph. The base image is the photograph to edit; "
        "the mask marks the only area you may change (white).",
        "Put into the bed:",
    ]
    for item in items:
        line = f"- {_LAYOUT_NOUNS[item] if item in layouts else FILL_ITEMS[item]}"
        if item in slots:
            line += (f". Use the real product from image {slots[item]}: the same shape, colours, "
                     "pattern and material; ignore that photograph's background and light")
            if item == "plush":
                line = line.replace("a few plush toys", "plush toys")
                line += f". Put in exactly the toys image {slots[item]} shows, once each"
        line += "."
        if item in layouts:
            line += _layout_clause(item, layouts[item], item in slots)
        parts.append(line)
    missing = [name for key, name in (("mattress", "mattress"), ("bedding", "bedding"),
                                      ("plush", "toys")) if key not in items]
    if missing:
        parts.append(f"Do not add any {' or '.join(missing)} the photograph does not already show.")
    parts.append(
        "Everything lies inside the frame at true scale and in the photograph's perspective: "
        "rails, posts and bars in front of it stay in front and cover it. Match the "
        "photograph's light and add soft contact shadows.")
    parts.append(
        "The bed frame itself stays exactly as photographed: same position, shape, "
        "construction, wood colour and grain. The background stays identical.")
    return "\n".join(parts + _note(note))


# ---------------------------------------------------------------------------
# Images
# ---------------------------------------------------------------------------
def _decode(raw: bytes, max_edge: int) -> Image.Image:
    image = Image.open(io.BytesIO(raw))
    image.load()
    # Upright like the browser shows it, transparency flattened onto white.
    image = nb3_client.opaque(ImageOps.exif_transpose(image))
    if max(image.size) > max_edge:
        image.thumbnail((max_edge, max_edge), Image.LANCZOS)
    return image


async def _read(upload: UploadFile, max_edge: int = retusz._WORK_MAX_EDGE) -> Image.Image:
    return await asyncio.to_thread(_decode, await upload.read(), max_edge)


def fill_area(bed: Image.Image) -> Image.Image:
    """The editable area of the fill step: the bed's box plus a margin."""
    x0, y0, x1, y1 = bed.getbbox()
    side = round(max(x1 - x0, y1 - y0) * _FILL_MARGIN)
    top = round(max(x1 - x0, y1 - y0) * _FILL_MARGIN_TOP)
    area = Image.new("L", bed.size, 0)
    area.paste(255, (max(0, x0 - side), max(0, y0 - top),
                     min(bed.width, x1 + side), min(bed.height, y1 + side)))
    return area


def bed_box(mask: Image.Image) -> Optional[tuple[float, float, float, float]]:
    """The bed's box as shares of the frame, stray specks of the mask ignored."""
    small = mask.convert("L")
    small.thumbnail((256, 256), Image.BOX)
    box = small.point(lambda v: 255 if v > 127 else 0).getbbox() or small.getbbox()
    if box is None:
        return None
    return (box[0] / small.width, box[1] / small.height, box[2] / small.width, box[3] / small.height)


def place_bed(full: Image.Image, bed: Image.Image, pattern: Image.Image) -> tuple[Image.Image, Image.Image, bool]:
    """The packshot's bed moved into the frame of the placement photo, whose bed
    mask is ``pattern``: the frame takes that photo's proportions, the bed its
    width, its horizontal centre and the height of its feet. Matching the width
    keeps the scale even when a tall house bed follows a low one. The bed is
    only ever scaled down, and shrunk further if it would leave the frame.

    Returns (photo on flat grey, bed mask at the same size, whether the bed
    touches the packshot's edge and so may have been cut off by it)."""
    x0, y0, x1, y1 = bed_box(bed)
    px0, _py0, px1, py1 = bed_box(pattern)
    ratio = pattern.width / pattern.height
    bed_w, bed_h = (x1 - x0) * full.width, (y1 - y0) * full.height
    # Everything below in units of the new frame's height.
    margin = _FRAME_MARGIN
    feet = min(py1, 1 - margin)
    width = min((px1 - px0) * ratio, ratio - 2 * margin, max(feet - margin, 0.1) * bed_w / bed_h)
    centre = min(max((px0 + px1) / 2 * ratio, margin + width / 2), ratio - margin - width / 2)
    # The photo's own size, or smaller when the bed would have to be enlarged.
    height = min(max(full.size) / max(ratio, 1.0), bed_w / width)
    scale = width * height / bed_w
    frame = (max(1, round(ratio * height)), max(1, round(height)))
    size = (max(1, round(full.width * scale)), max(1, round(full.height * scale)))
    left = round(centre * height - (x0 + x1) / 2 * size[0])
    top = round(feet * height - y1 * size[1])

    mask = Image.new("L", frame, 0)
    mask.paste(nb3_client.binarize_mask(bed, size), (left, top))
    moved = Image.new("RGB", frame, _EMPTY)
    moved.paste(full.resize(size, Image.LANCZOS), (left, top))
    # Only the bed is kept (plus a thin rim): no edge of the old photo to copy.
    rim = nb3_client.binarize_mask(mask, frame, grow_px=_EDGE_PX)
    canvas = Image.composite(moved, Image.new("RGB", frame, _EMPTY), rim)
    cut = min(x0, y0, 1 - x1, 1 - y1) < _CUT_MARGIN
    return canvas, mask, cut


async def _load_mask(mask: Optional[UploadFile], mask_ref: str, size: tuple[int, int]):
    """(bed mask at ``size``, None) or (None, validation error)."""
    try:
        if mask is not None:
            image = Image.open(io.BytesIO(await mask.read()))
            image.load()
        else:
            path = retusz._resolve_mask_ref(mask_ref)
            if path is None:
                code = "BAD_MASK" if mask_ref else "MISSING_MASK"
                return None, _validation_error("Brak maski łóżka albo wygasła — zaznacz ją ponownie (krok 1).", code)
            image = Image.open(path)
            image.load()
    except Exception:
        return None, _validation_error("Nie udało się odczytać maski.", "BAD_MASK")
    bed = await asyncio.to_thread(nb3_client.binarize_mask, image, size)
    if bed.getbbox() is None:
        return None, _validation_error("Maska jest pusta — łóżko musi być na niej białe.", "EMPTY_MASK")
    return bed, None


async def _edit(*, api_key: str, model: str, full: Image.Image, area: Image.Image,
                references: list[tuple[str, Image.Image]], prompt: str, summary: str, task: str,
                output_format: str, output_quality: str):
    """One hard-mask edit of ``full`` inside ``area`` (white), original pixels
    outside it, back at the photo's own size."""
    base = nb3_client.fit_for_mask_edit(full)
    binary = nb3_client.binarize_mask(area, base.size)
    images = [nb3_client.InputImage(base, "base_image"),
              nb3_client.InputImage(binary.convert("RGB"), "mask")]
    images += [nb3_client.InputImage(image, "", "image/jpeg") for _role, image in references]
    size = nb3_client.nearest_output_size(*base.size)
    body = nb3_client.build_request(model=model, prompt=prompt, images=images,
                                    image_size=size, thinking_level="medium")
    try:
        result = await asyncio.to_thread(nb3_client.create_interaction, api_key.strip(), body)
    except Exception as exc:
        return retusz._failure(exc)
    if not result.images:
        return retusz._no_image()
    edited = result.images[0].convert("RGB")
    drift = abs((edited.width / edited.height) / (full.width / full.height) - 1)
    feather = max(1, round(max(full.size) / max(base.size)))
    final = await asyncio.to_thread(retusz.composite_inside_mask, full, edited, area, feather)
    generation_id, master, cost = await asyncio.to_thread(
        retusz._persist, final, model=model, size=size, prompt=prompt, summary=summary,
        sources=[("base_image", base), ("mask", binary), *references],
        elapsed_ms=result.elapsed_ms,
        meta={"nano_sofa_mode": "meli-scene", "nano_sofa_retusz_task": task},
    )
    image_url, fmt, _ = await retusz._derived_url(master, output_format, _parse_quality(output_quality), False)
    await asyncio.to_thread(retusz._prune_storage)
    return {
        "success": True, "generation_id": generation_id, "image_url": image_url,
        # The lossless render, for the next step (``image_ref``).
        "image_ref": master.name,
        "format": fmt, "cost": cost, "elapsed_ms": result.elapsed_ms, "model": model,
        "width": final.width, "height": final.height,
        "warning": ("Model zmienił proporcje kadru — sprawdź krawędzie łóżka albo ponów to zdjęcie."
                    if drift > _RATIO_TOLERANCE else ""),
    }


# ---------------------------------------------------------------------------
# Routes (models and prices: /api/retusz/config)
# ---------------------------------------------------------------------------
@router.post("/api/meli-scene/mask")
async def scene_mask(
    api_key: str = Form(""),
    model: str = Form(""),
    image: Optional[UploadFile] = File(None),
):
    model = registry.resolve(model, retusz.SURFACE)
    err = retusz._check_common(api_key, model, image)
    if err is not None:
        return err
    try:
        base = nb3_client.fit_for_mask_edit(await _read(image))
    except Exception:
        return _validation_error("Nie udało się odczytać zdjęcia.", "BAD_INPUT_IMAGE")
    prompt = build_bed_mask_prompt()
    size = nb3_client.nearest_output_size(*base.size)
    body = nb3_client.build_request(model=model, prompt=prompt, images=[nb3_client.InputImage(base)],
                                    image_size=size, thinking_level="medium")
    try:
        result = await asyncio.to_thread(nb3_client.create_interaction, api_key.strip(), body)
    except Exception as exc:
        return retusz._failure(exc)
    if not result.images:
        return retusz._no_image()
    mask = await asyncio.to_thread(nb3_client.binarize_mask, result.images[0], base.size)
    coverage = nb3_client.mask_coverage(mask)
    _gid, _master, cost = await asyncio.to_thread(
        retusz._persist, result.images[0], model=model, size=size, prompt=prompt,
        summary="Meli Tła · maska", sources=[("base_image", base)], elapsed_ms=result.elapsed_ms,
        meta={"nano_sofa_mode": "meli-scene", "nano_sofa_retusz_task": "scene:mask"},
    )
    path = await asyncio.to_thread(retusz._save_mask, mask)
    return {
        "success": True, "mask_url": f"/api/outputs/{path.name}", "mask_ref": path.name,
        "coverage": round(coverage, 4), "cost": cost, "elapsed_ms": result.elapsed_ms, "model": model,
        "warning": ("Maska jest prawie pusta albo prawie pełna — sprawdź ją."
                    if coverage < 0.01 or coverage > 0.95 else ""),
    }


@router.post("/api/meli-scene/background")
async def scene_background(
    api_key: str = Form(""),
    model: str = Form(""),
    mask_ref: str = Form(""),
    note: str = Form(""),
    output_format: str = Form("jpg"),
    output_quality: str = Form("92"),
    placement_mask_ref: str = Form(""),
    image: Optional[UploadFile] = File(None),
    mask: Optional[UploadFile] = File(None),
    background: Optional[UploadFile] = File(None),
    placement: Optional[UploadFile] = File(None),
):
    """``placement``: a photo of a bed standing the way this one should, with its
    bed mask from /api/meli-scene/mask (one call serves the whole batch). The
    bed then moves in the frame, so the answer carries its new ``mask_ref``."""
    model = registry.resolve(model, retusz.SURFACE)
    err = retusz._check_common(api_key, model, image)
    if err is not None:
        return err
    if background is None:
        return _validation_error("Wgraj zdjęcie tła (krok 2).", "MISSING_BACKGROUND")
    try:
        full = await _read(image)
    except Exception:
        return _validation_error("Nie udało się odczytać zdjęcia.", "BAD_INPUT_IMAGE")
    try:
        setting = await _read(background, _REF_MAX_EDGE)
    except Exception:
        return _validation_error("Nie udało się odczytać zdjęcia tła.", "BAD_BACKGROUND")
    bed, err = await _load_mask(mask, mask_ref, nb3_client.fit_for_mask_edit(full).size)
    if err is not None:
        return err
    references = [("background_reference", setting)]
    cut = False
    if placement is not None:
        pattern_path = retusz._resolve_mask_ref(placement_mask_ref)
        try:
            references.append(("placement_reference", await _read(placement, _REF_MAX_EDGE)))
            pattern = Image.open(pattern_path).convert("L")
        except Exception:
            pattern = None
        if pattern is None or bed_box(pattern) is None:
            return _validation_error(
                "Nie udało się odczytać łóżka ze zdjęcia wzoru ustawienia — spróbuj ponownie "
                "albo wybierz inne zdjęcie.", "BAD_PLACEMENT")
        full, bed, cut = await asyncio.to_thread(place_bed, full, bed, pattern)
    area = nb3_client.binarize_mask(ImageChops.invert(bed), bed.size, grow_px=_EDGE_PX)
    if area.getbbox() is None:
        return _validation_error("Maska obejmuje cały kadr — nie ma tła do zmiany.", "FULL_MASK")
    result = await _edit(
        api_key=api_key, model=model, full=full, area=area, references=references,
        prompt=build_background_prompt(note, placement=placement is not None),
        summary="Meli Tła · tło", task="scene:background",
        output_format=output_format, output_quality=output_quality)
    if placement is not None and isinstance(result, dict):
        path = await asyncio.to_thread(retusz._save_mask, bed)
        result["mask_ref"] = path.name
        if cut:
            result["warning"] = " ".join(filter(None, [
                result["warning"], "Łóżko dotyka krawędzi packshotu — jeśli było nią ucięte, "
                                   "w nowym kadrze będzie to widać."]))
    return result


@router.post("/api/meli-scene/fill")
async def scene_fill(
    api_key: str = Form(""),
    model: str = Form(""),
    mask_ref: str = Form(""),
    items: str = Form(""),
    note: str = Form(""),
    image_ref: str = Form(""),
    output_format: str = Form("jpg"),
    output_quality: str = Form("92"),
    image: Optional[UploadFile] = File(None),
    mask: Optional[UploadFile] = File(None),
    mattress_image: Optional[UploadFile] = File(None),
    bedding_image: Optional[UploadFile] = File(None),
    plush_image: Optional[UploadFile] = File(None),
    bedding_layout: Optional[UploadFile] = File(None),
    plush_layout: Optional[UploadFile] = File(None),
):
    """``image_ref`` (a background-step render) is used instead of ``image`` (the packshot)."""
    model = registry.resolve(model, retusz.SURFACE)
    err = retusz._check_common(api_key, model, image if image is not None else (image_ref or None))
    if err is not None:
        return err
    asked = {i.strip() for i in items.split(",")}
    chosen = [i for i in FILL_ITEMS if i in asked]
    if not chosen:
        return _validation_error("Wybierz, co dodać do łóżka: materac, pościel albo pluszaki.", "MISSING_ITEMS")
    try:
        if image_ref:
            path = retusz._resolve_output(image_ref, ".png")
            if path is None:
                return _validation_error("Zdjęcie z nowym tłem wygasło — zrób je ponownie (krok 2).", "BAD_IMAGE_REF")
            full = await asyncio.to_thread(lambda: Image.open(path).convert("RGB"))
        else:
            full = await _read(image)
    except Exception:
        return _validation_error("Nie udało się odczytać zdjęcia.", "BAD_INPUT_IMAGE")
    bed, err = await _load_mask(mask, mask_ref, nb3_client.fit_for_mask_edit(full).size)
    if err is not None:
        return err
    products = {"mattress": mattress_image, "bedding": bedding_image, "plush": plush_image}
    arrangements = {"bedding": bedding_layout, "plush": plush_layout}
    references: list[tuple[str, Image.Image]] = []
    slots: dict[str, int] = {}
    layouts: dict[str, int] = {}
    for item in chosen:
        for kind, upload, target in (("reference", products[item], slots),
                                     ("layout", arrangements.get(item), layouts)):
            if upload is None:
                continue
            try:
                references.append((f"{item}_{kind}", await _read(upload, _REF_MAX_EDGE)))
            except Exception:
                return _validation_error("Nie udało się odczytać zdjęcia wypełnienia.", "BAD_ITEM_IMAGE")
            target[item] = 2 + len(references)
    return await _edit(
        api_key=api_key, model=model, full=full, area=fill_area(bed), references=references,
        prompt=build_fill_prompt(chosen, slots, note, layouts), summary=f"Meli Tła · {', '.join(chosen)}",
        task=f"scene:fill:{','.join(chosen)}", output_format=output_format, output_quality=output_quality)
