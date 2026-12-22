"""Meli Tła — a set of wooden-bed packshots moved into one setting (Lab, /meli-scene).

The page runs three steps over a whole folder, one request per photo, all on
Nano Banana 3 with the user's own Google key (see studio/retusz.py, whose mask
and compositing helpers this module reuses):

- ``/api/meli-scene/mask``       — the bed (white) against everything else;
- ``/api/meli-scene/background`` — the bed's original pixels pasted into the
  user's photo of an empty room, for every packshot at the same width, centre
  and floor line (``place``). The model is asked for the shadows only, and only
  the shadows are taken from its answer: left to redraw the room it stretched
  the legs down to its own floor, differently each time (see
  studio/bed_placement.py). The bed has moved, so the answer carries its new
  ``mask_ref``, which the fill step has to use;
- ``/api/meli-scene/fill``       — a mattress, bedding and / or plush toys put
  into the bed, each optionally from the user's product photo and arranged like
  on a second photo (bedding, toys), or all of them from one photo (``set_image``). The new things overlap the frame, so the bed's own pixels
  cannot be locked here: the edit is confined to a box around the bed instead.
"""

from __future__ import annotations

import asyncio
import io
from typing import Callable, Optional

from fastapi import APIRouter, File, Form, UploadFile
from PIL import Image, ImageChops, ImageOps

from app.core.model_registry import registry
from studio import bed_placement, nb3_client, retusz
from studio.errors import _validation_error
from studio.media import _parse_quality

router = APIRouter()

# The editable background reaches this far (px of the ≤2K edit) into the bed's
# edge: it swallows the thin fringe of the old background around the wood.
_EDGE_PX = 2
# The answer is laid over the original; a different proportion would shift it.
_RATIO_TOLERANCE = 0.02
_REF_MAX_EDGE = 2048
# ``size`` "1K": pictures at most this large, the longest edge that still counts
# as Google's cheaper 1K tier (nb3_client.nearest_output_size). Anything else:
# the packshot's own size, edited at up to 2K.
_SMALL_EDGE = 1200
# Fill box around the bed: toys and pillows may stick out above the frame.
_FILL_MARGIN = 0.04
_FILL_MARGIN_TOP = 0.12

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


def build_shadow_prompt() -> str:
    """Images in the turn: 1 = the bed pasted into the room, 2 = the mask."""
    return "\n".join([
        "This picture was assembled from two photographs: a wooden bed was cut out and placed "
        "into a photograph of a room, so it casts no shadow yet. Add the missing shadows. The "
        "base image is the picture to edit; the mask marks the only area you may change "
        "(white): the room around the bed and what is visible through its openings.",
        "Add a dark, narrow contact shadow where each leg, drawer or rail meets or nearly "
        "meets the floor, a soft shadow on the floor under the whole bed, and a faint, wide "
        "shadow of the frame on the floor and wall behind it. Follow the direction and "
        "softness of the light in the room.",
        "Change nothing else. The room stays identical: the same wall, wallpaper motifs, floor "
        "boards, furniture and decor in the same places, the same colours and exposure. The bed "
        "stays exactly as it is, in the same place and size; its legs end where they end now — "
        "do not lengthen them and do not add legs, feet, a mattress, bedding, toys or text.",
        "Keep exactly the same framing and proportions.",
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


def _set_clause(items: list[str], slot: int) -> str:
    """Everything from one photo, usually of a styled bed, or of the products side by side."""
    nouns = ["mattress" if i == "mattress" else _LAYOUT_NOUNS[i] for i in items]
    parts = [
        f"Image {slot} is one photograph of all these things. Take the real {', '.join(nouns)} "
        "from it: the same shapes, colours, patterns and materials, the same number of pieces, "
        "each of them once.",
    ]
    if "mattress" in items:
        parts.append(f"The mattress may be hidden under the bedding in image {slot}, or missing "
                     "there: then use a plain white one.")
    loose = [_LAYOUT_NOUNS[i] for i in items if i in _LAYOUT_NOUNS]
    if loose:
        parts.append(
            f"If image {slot} shows no {' or no '.join(loose)}, do not invent any. If it shows "
            "the things in a bed, arrange them the same way: the same places (which end, which "
            "side, on or against what), poses, overlaps, folds and size relative to the bed. If "
            "it shows them laid out separately, make the bed with them neatly, pillows at the "
            "headboard end.")
    parts.append(f"Take nothing else from image {slot}: not its bed frame, room, other items, "
                 "camera angle or light. Redraw everything in the base photograph's own perspective.")
    return " ".join(parts)


def build_fill_prompt(items: list[str], slots: dict[str, int], note: str = "",
                      layouts: Optional[dict[str, int]] = None, set_slot: int = 0) -> str:
    """Images in the turn: 1 = photo, 2 = mask, then per item its product photo
    (``slots``: item → image number) and its arrangement photo (``layouts``), or
    one photo of everything (``set_slot``: its image number)."""
    layouts = layouts or {}
    parts = [
        "Furnish the wooden bed in this photograph. The base image is the photograph to edit; "
        "the mask marks the only area you may change (white).",
        "Put into the bed:",
    ]
    for item in items:
        own_words = item in layouts or (set_slot and item in _LAYOUT_NOUNS)
        line = f"- {_LAYOUT_NOUNS[item] if own_words else FILL_ITEMS[item]}"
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
    if set_slot:
        parts.append(_set_clause(items, set_slot))
    missing = [name for key, name in (("mattress", "mattress"), ("bedding", "bedding"),
                                      ("plush", "toys")) if key not in items]
    if missing:
        parts.append(f"Do not add any {' or '.join(missing)} the base photograph does not already show, "
                     "even if another image shows them.")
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


def _max_edge(size: str) -> int:
    return _SMALL_EDGE if size == "1K" else retusz._WORK_MAX_EDGE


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
                output_format: str, output_quality: str,
                merge: Optional[Callable[[Image.Image], tuple[Image.Image, str]]] = None):
    """One hard-mask edit of ``full`` inside ``area`` (white), back at the
    photo's own size with the original pixels outside the area. ``merge``
    replaces that: the model's answer → (the final image, a warning)."""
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
    warning = ""
    if merge is not None:
        final, warning = await asyncio.to_thread(merge, edited)
    else:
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
                    if drift > _RATIO_TOLERANCE else warning),
    }


# ---------------------------------------------------------------------------
# Routes (models and prices: /api/retusz/config)
# ---------------------------------------------------------------------------
@router.post("/api/meli-scene/mask")
async def scene_mask(
    api_key: str = Form(""),
    model: str = Form(""),
    size: str = Form(""),
    image: Optional[UploadFile] = File(None),
):
    model = registry.resolve(model, retusz.SURFACE)
    err = retusz._check_common(api_key, model, image)
    if err is not None:
        return err
    try:
        base = nb3_client.fit_for_mask_edit(await _read(image, _max_edge(size)))
    except Exception:
        return _validation_error("Nie udało się odczytać zdjęcia.", "BAD_INPUT_IMAGE")
    prompt = build_bed_mask_prompt()
    tier = nb3_client.nearest_output_size(*base.size)
    body = nb3_client.build_request(model=model, prompt=prompt, images=[nb3_client.InputImage(base)],
                                    image_size=tier, thinking_level="medium")
    try:
        result = await asyncio.to_thread(nb3_client.create_interaction, api_key.strip(), body)
    except Exception as exc:
        return retusz._failure(exc)
    if not result.images:
        return retusz._no_image()
    mask = await asyncio.to_thread(nb3_client.binarize_mask, result.images[0], base.size)
    coverage = nb3_client.mask_coverage(mask)
    _gid, _master, cost = await asyncio.to_thread(
        retusz._persist, result.images[0], model=model, size=tier, prompt=prompt,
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
    place: str = Form(""),
    size: str = Form(""),
    output_format: str = Form("jpg"),
    output_quality: str = Form("92"),
    image: Optional[UploadFile] = File(None),
    mask: Optional[UploadFile] = File(None),
    background: Optional[UploadFile] = File(None),
):
    """``place``: "width,centre,floor line" as shares of the frame, the same for
    the whole batch; without it the bed keeps its place on the packshot."""
    model = registry.resolve(model, retusz.SURFACE)
    err = retusz._check_common(api_key, model, image)
    if err is not None:
        return err
    if background is None:
        return _validation_error("Wgraj zdjęcie tła (krok 2).", "MISSING_BACKGROUND")
    spot = bed_placement.parse_place(place) if place else None
    if place and spot is None:
        return _validation_error("Nieprawidłowe ustawienie łóżka w kadrze.", "BAD_PLACE")
    try:
        full = await _read(image)
    except Exception:
        return _validation_error("Nie udało się odczytać zdjęcia.", "BAD_INPUT_IMAGE")
    try:
        room = await _read(background)
    except Exception:
        return _validation_error("Nie udało się odczytać zdjęcia tła.", "BAD_BACKGROUND")
    bed, err = await _load_mask(mask, mask_ref, nb3_client.fit_for_mask_edit(full).size)
    if err is not None:
        return err
    if ImageChops.invert(bed).getbbox() is None:
        return _validation_error("Maska obejmuje cały kadr — nie ma tła do zmiany.", "FULL_MASK")
    if bed_placement.bed_box(bed) is None:
        return _validation_error("Maska jest prawie pusta — zaznacz łóżko ponownie (krok 1).", "EMPTY_MASK")
    canvas, placed, cut = await asyncio.to_thread(bed_placement.place_bed, full, bed, room, spot, _max_edge(size))

    def shade(answer: Image.Image) -> tuple[Image.Image, str]:
        final, shaded = bed_placement.shade_room(canvas, answer, placed)
        return final, "" if shaded else "Model nie dodał cieni pod łóżkiem — ponów to zdjęcie."

    result = await _edit(
        api_key=api_key, model=model, full=canvas,
        area=nb3_client.binarize_mask(ImageChops.invert(placed), placed.size, grow_px=_EDGE_PX),
        references=[], prompt=build_shadow_prompt(), summary="Meli Tła · tło", task="scene:background",
        output_format=output_format, output_quality=output_quality, merge=shade)
    if isinstance(result, dict):
        path = await asyncio.to_thread(retusz._save_mask, placed)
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
    size: str = Form(""),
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
    set_image: Optional[UploadFile] = File(None),
):
    """``image_ref`` (a background-step render) is used instead of ``image`` (the
    packshot), and ``set_image`` (one photo of everything) instead of the photos
    of the single items."""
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
        full.thumbnail((_max_edge(size),) * 2, Image.LANCZOS)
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
    if set_image is not None:
        try:
            references.append(("set_reference", await _read(set_image, _REF_MAX_EDGE)))
        except Exception:
            return _validation_error("Nie udało się odczytać zdjęcia wypełnienia.", "BAD_ITEM_IMAGE")
    for item in chosen if set_image is None else []:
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
        prompt=build_fill_prompt(chosen, slots, note, layouts, set_slot=3 if set_image is not None else 0),
        summary=f"Meli Tła · {', '.join(chosen)}",
        task=f"scene:fill:{','.join(chosen)}", output_format=output_format, output_quality=output_quality)
