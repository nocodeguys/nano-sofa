"""Retusz — Nano Banana 3 photo edits (Lab tab, /retusz).

Four edits on one uploaded photo, all on Google's Interactions API with the
user's own Google AI Studio key (see studio/nb3_client.py):

- ``/api/retusz/mask``    — NB3 segments the upholstery (or the whole product)
  and the server turns its answer into a strict black/white PNG mask;
- ``/api/retusz/recolor`` — a hard-mask edit: only the white area of the mask
  changes — a catalogue colour, a catalogue fabric, or both (``keep_color``
  changes the weave only). A fabric with a curated close-up in
  material-references/ sends it as an extra reference: the base + mask lock
  the framing, so the swatch can steer the weave here without the framing
  collapse it causes in Warianty (ARCHITECTURE invariant 4). With ``crop`` on
  the edit runs on a box around the mask scaled up to the 2K budget and is
  pasted back into the full-resolution photo (more pixels per loop / rib, and
  the photo keeps its size); with ``strict`` on only the mask area is
  composited, so the background, legs and shadows stay pixel-identical;
- ``/api/retusz/cutout``  — the product on a transparent background (RGBA);
- ``/api/retusz/upscale`` — the photo re-rendered at 2K / 4K / 8K.

Models come from app-v2/models.json (surface "retusz"); no model id lives here.
"""

from __future__ import annotations

import asyncio
import math
import re
import time
import uuid
from pathlib import Path
from typing import Optional, Sequence

from fastapi import APIRouter, File, Form, UploadFile
from fastapi.responses import JSONResponse
from PIL import Image, ImageFilter

from app.core.cost_tracker import new_generation_id
from app.core.generator import classify_exception
from app.core.model_registry import registry
from app.core.prompt.sections import fabric_behavior, fabric_construction
from studio import nb3_client
from studio.catalog import CATALOG, flatten_colors, material_structure
from studio.errors import _validation_error
from studio.external_engine import persist_external_render
from studio.media import _derived_url, _parse_quality, _prune_storage, _save_upload
from studio.paths import _OUTPUT_DIR, logger
from studio.request_builder import _material_behavior_reference_path, _material_reference_path

router = APIRouter()

SURFACE = "retusz"
ENGINE = "gemini-nb3"
_HEX_RE = re.compile(r"^#?([0-9a-fA-F]{6})$")
_PRODUCTS = {"sofa": "sofa", "bed": "upholstered bed", "chair": "armchair"}
_MASK_TARGETS = ("upholstery", "product")
_UPSCALE_SIZES = ("2K", "4K", "8K")
# 8K upscaling needs an input of roughly 2K or more (Google, 2026-12).
_UPSCALE_8K_MIN_EDGE = 1800
_UPSCALE_MAX_INPUT_EDGE = 4096
_MASK_SUFFIX = "_mask.png"
_BILLING_HINTS = ("insufficient funds", "prepay", "billing", "paid tier", "credits")
# Fabric edit on a crop: margin around the mask's bounding box (share of its
# longest side, at least _CROP_MIN_MARGIN_PX), and no crop when the box would
# cover most of the frame anyway.
_CROP_MARGIN = 0.08
_CROP_MIN_MARGIN_PX = 24
_CROP_MAX_AREA = 0.85
# The working copy of an upload never exceeds 8K on its longest edge.
_WORK_MAX_EDGE = 8192
# The fabric close-up is sent at most this large (curated refs are ~1.4K).
_FABRIC_REF_MAX_EDGE = 1536


# ---------------------------------------------------------------------------
# Config + helpers
# ---------------------------------------------------------------------------
def _models() -> dict[str, dict]:
    out = {}
    for m in registry.for_surface(SURFACE, include_deprecated=False):
        out[m.id] = {
            "id": m.id,
            "label": m.label,
            "prices": {r: m.price_per_image(r) for r in nb3_client.OUTPUT_SIZES
                       if m.price_per_image(r) > 0},
            "note": m.note_pl,
        }
    return out


def _price(model: str, size: str) -> float:
    m = registry.get(model)
    return m.price_per_image(size) if m is not None else 0.0


def _product_noun(product: str) -> str:
    return _PRODUCTS.get((product or "").strip(), "sofa")


def _failure(exc: Exception) -> JSONResponse:
    """Classified error in the app-wide JSON shape. A 402 / prepayment error
    gets its own billing message (the shared catalog has none for images)."""
    info = classify_exception(exc)
    detail = str(exc)[:500]
    code = getattr(exc, "code", None)
    if code == 402 or any(h in detail.lower() for h in _BILLING_HINTS):
        return JSONResponse({
            "error": "Brak środków lub rozliczeń na projekcie Google powiązanym z kluczem. "
                     "Nano Banana 3 działa tylko w płatnym tierze: sprawdź billing / saldo "
                     "w Google AI Studio i spróbuj ponownie.",
            "error_code": "BILLING_REQUIRED", "detail_en": detail, "retryable": False,
        }, status_code=402)
    return JSONResponse({
        "error": info.message_pl, "error_code": info.error_code,
        "detail_en": detail, "retryable": info.retryable,
    }, status_code=info.http_status)


def _no_image() -> JSONResponse:
    return JSONResponse({
        "error": "Model nie zwrócił obrazu — prawdopodobnie blokada treści. "
                 "Zmień zdjęcie albo polecenie i spróbuj ponownie.",
        "error_code": "SAFETY_NO_IMAGE", "retryable": False,
    }, status_code=422)


def _check_common(api_key: str, model: str, image: Optional[UploadFile]):
    if model not in _models():
        return _validation_error("Ten model nie obsługuje Retuszu.", "UNKNOWN_MODEL")
    if not api_key.strip():
        return _validation_error("Wklej klucz Google (AIza…) na górze strony.", "MISSING_API_KEY")
    if image is None:
        return _validation_error("Wgraj zdjęcie do edycji.", "MISSING_BASE_IMAGE")
    return None


async def _load_upload(upload: UploadFile, suffix: str) -> tuple[Path, Image.Image]:
    path = await _save_upload(upload, suffix=suffix)
    image = Image.open(path)
    image.load()
    return path, image


def _resolve_output(ref: str, suffix: str) -> Optional[Path]:
    """A file this server wrote to the outputs folder, by its /api/outputs name."""
    name = Path((ref or "").split("?", 1)[0]).name
    if not name.endswith(suffix):
        return None
    candidate = (_OUTPUT_DIR / name).resolve()
    if candidate.parent != _OUTPUT_DIR.resolve() or not candidate.is_file():
        return None
    return candidate


def _resolve_mask_ref(mask_ref: str) -> Optional[Path]:
    """A mask produced earlier by /api/retusz/mask, by its /api/outputs name."""
    return _resolve_output(mask_ref, _MASK_SUFFIX)


def _persist(image: Image.Image, *, model: str, size: str, prompt: str, summary: str,
             sources: list[tuple[str, Image.Image]], elapsed_ms: int, meta: dict) -> tuple[str, Path, float]:
    generation_id = new_generation_id()
    cost = _price(model, size)
    path = persist_external_render(
        image=image, engine=ENGINE, model=model, generation_id=generation_id,
        references=[(role, role, img) for role, img in sources],
        cost=cost, elapsed_ms=elapsed_ms, resolution=size, prompt=prompt,
        prompt_summary=summary, png_meta={"nano_sofa_mode": "retusz", **meta},
    )
    return generation_id, path, cost


# ---------------------------------------------------------------------------
# Prompts (English — the UI is Polish, prompts are not)
# ---------------------------------------------------------------------------
def build_mask_prompt(product: str, target: str) -> str:
    noun = _product_noun(product)
    if target == "product":
        white = (f"every pixel of the {noun} itself — its upholstery, cushions, pillows, "
                 "frame and legs")
        black = "the floor, wall, rug, decor, cast shadows and everything that is not the product"
    else:
        white = (f"every pixel of the {noun}'s upholstery fabric — seat, backrest, arms, "
                 "seat and back cushions and loose pillows covered in that fabric")
        black = ("legs, feet, plinth, any visible wooden or metal frame, the floor, wall, rug, "
                 "decor, cast shadows and everything that is not upholstery fabric")
    return (
        "Create a segmentation mask of this photograph. Output an image with exactly the "
        "same framing and proportions as the input in which "
        f"{white} is pure white (#FFFFFF), and {black} is pure black (#000000). "
        "Clean, hard edges that follow the real outline; no grey, no gradients, "
        "no outlines, no text."
    )


def build_recolor_prompt(*, product: str, color_text: str, hex_value: str,
                         material: Optional[dict], note: str = "", keep_color: bool = False,
                         structure: str = "", fabric_slot: int = 0, behavior_slot: int = 0) -> str:
    """The mask-edit prompt. Images in the turn: 1 = base, 2 = mask, then the
    fabric close-up (``fabric_slot``), the fabric on a fold (``behavior_slot``)
    and the flat colour patch (always last, when there is a hex)."""
    noun = _product_noun(product)
    parts = [
        f"Edit the upholstery of the {noun} in this photograph. The base image is the "
        "photograph to edit; the mask marks the only area you may change (white).",
    ]
    if keep_color:
        parts.append(
            "Keep the upholstery's current colour exactly: the same hue, lightness and "
            "saturation it has in the photograph. Only the fabric construction changes.")
        colour_source = "the photograph's current upholstery colour"
    else:
        hex_clause = f" (exact colour {hex_value}; the last image is a flat patch of it)" if hex_value else ""
        parts.append(
            f"New upholstery colour: {color_text}{hex_clause}. Match its hue, lightness and "
            "saturation as it would look under this photograph's existing lighting.")
        colour_source = f"the new upholstery colour ({color_text})"

    if material:
        # Invariant (ARCHITECTURE.md): the material noun and its texture spec
        # always come from the same catalogue entry.
        parts.append(f"New fabric: {material['noun_en']}. Texture: {material['texture_en']}")
        if fabric_slot:
            # Same construction wording as the studio's MATERIAL TEXTURE
            # AUTHORITY paragraph (looped / ribbed / default). Tried on bouclé
            # on 2026-12-09 and dropped: its restrained dialect, and an extra
            # sentence saying the close-up shows ~10 × 10 cm. Both gave larger,
            # contrastier loops; the more the prompt dwells on the close-up,
            # the more literally NB3 copies its loops.
            construction, ignored = fabric_construction(
                noun, looped=structure == "looped", ribbed=structure == "ribbed")
            parts.append(
                f"FABRIC REFERENCE (image {fabric_slot}, the close-up photograph right after "
                f"the mask): a close-up of the real new fabric. {construction}"
                f"Work only inside the mask. IGNORE the photographed {ignored} of image "
                f"{fabric_slot}: the colour is {colour_source}; folds, light and perspective "
                "come from the base image.")
        if behavior_slot:
            parts.append(fabric_behavior(behavior_slot, looped=structure == "looped"))
        parts.append(
            f"Render the new weave at its true physical scale on a full-size {noun} and "
            "replace the original fabric's texture completely: none of its old weave, pile "
            "or sheen may show through.")
        parts.append(
            "Keep the upholstery's shape, seams, piping, cushion splits, folds and creases "
            "exactly where they are, and keep the direction and softness of the existing "
            "light and shadows; the new fabric answers that light with its own natural "
            "sheen. Everything outside the mask stays identical.")
    else:
        parts.append(
            "Keep the existing fabric exactly: same weave, pile, texture scale and sheen; "
            "change only its colour.")
        parts.append(
            "Keep the upholstery's shape, seams, piping, cushion splits, folds, creases, "
            "highlights and shadows exactly where they are; only the fabric colour change. "
            "Everything outside the mask stays identical.")
    note = " ".join((note or "").split())[:400]
    if note:
        parts.append(f"Additional instruction: {note}")
    avoid = [a for a in (material or {}).get("avoid_en", []) if a]
    if avoid:
        # Constraints last: Google's Gemini 3 guide warns that early negatives
        # are over-weighted (docs/research/nano-banana-state.md).
        parts.append(f"The new fabric must not look like any of these: {', '.join(avoid)}.")
    return "\n".join(parts)


def build_cutout_prompt(product: str, shadow: bool) -> str:
    noun = _product_noun(product)
    shadow_clause = (
        "Keep a soft, natural contact shadow directly under the product as semi-transparent "
        "pixels." if shadow else "Do not keep any shadow."
    )
    return (
        f"Extract the {noun} from this photograph onto a transparent background. Keep the "
        "product exactly as photographed: same shape, proportions, perspective, colour, fabric "
        "texture, seams, legs and every detail, at the same position and scale in the frame. "
        f"Remove the floor, wall, rug, decor and every other object. {shadow_clause}"
    )


# ---------------------------------------------------------------------------
# Colour / material resolution (catalogue, read at call time)
# ---------------------------------------------------------------------------
def resolve_color(color_id: str, custom_hex: str, custom_name: str) -> Optional[dict]:
    if color_id:
        entry = next((c for c in flatten_colors(CATALOG) if c["id"] == color_id), None)
        if entry is None:
            return None
        return {"id": entry["id"], "name": entry["name_pl"], "text": entry["prompt_en"],
                "hex": entry["hex"], "material": entry.get("material", "")}
    match = _HEX_RE.match((custom_hex or "").strip())
    hex_value = f"#{match.group(1).upper()}" if match else ""
    name = " ".join((custom_name or "").split())[:80]
    if not hex_value and not name:
        return None
    return {"id": "custom", "name": name or hex_value, "text": name or f"the colour {hex_value}",
            "hex": hex_value, "material": ""}


def resolve_material(material_id: str) -> Optional[dict]:
    if not material_id:
        return None
    return next((m for m in CATALOG.get("materials", []) if m["id"] == material_id), None)


def composite_inside_mask(original: Image.Image, edited: Image.Image, mask: Image.Image,
                          feather_px: int = 2) -> Image.Image:
    """The edit inside the mask, the original pixels outside it."""
    edited = edited.convert("RGB")
    if edited.size != original.size:
        edited = edited.resize(original.size, Image.LANCZOS)
    alpha = mask.convert("L")
    if alpha.size != original.size:
        alpha = alpha.resize(original.size, Image.BILINEAR)
    if feather_px > 0:
        alpha = alpha.filter(ImageFilter.GaussianBlur(feather_px))
    return Image.composite(edited, original.convert("RGB"), alpha)


def _fabric_photo(image: Image.Image) -> Image.Image:
    image = nb3_client.opaque(image)
    image.thumbnail((_FABRIC_REF_MAX_EDGE, _FABRIC_REF_MAX_EDGE), Image.LANCZOS)
    return image


def _open_fabric_photo(path: Optional[Path]) -> Optional[Image.Image]:
    if path is None:
        return None
    try:
        image = Image.open(path)
        image.load()
    except Exception as exc:
        logger.warning("Retusz: fabric reference %s unreadable: %s", path.name, exc)
        return None
    return _fabric_photo(image)


def fabric_references(material_id: str) -> tuple[Optional[Image.Image], Optional[Image.Image]]:
    """The material's curated (close-up, on-a-fold) photos from
    material-references/ — either may be None; both None → text-only edit."""
    return (_open_fabric_photo(_material_reference_path(material_id)),
            _open_fabric_photo(_material_behavior_reference_path(material_id)))


def _ratio(aspect: str) -> float:
    a, b = aspect.split(":")
    return int(a) / int(b)


def plan_crop(mask: Image.Image, aspects: Sequence[str]) -> Optional[tuple[int, int, int, int]]:
    """The box the fabric edit runs on: the mask's bounding box plus a margin,
    widened to the nearest aspect ratio the model renders (so its answer is not
    stretched on the way back) and kept inside the frame. None → edit the whole
    frame (empty mask, or the box would cover most of it anyway)."""
    width, height = mask.size
    bbox = mask.convert("L").point(lambda v: 255 if v > 127 else 0).getbbox()
    if bbox is None:
        return None
    x0, y0, x1, y1 = bbox
    margin = max(_CROP_MIN_MARGIN_PX, round(max(x1 - x0, y1 - y0) * _CROP_MARGIN))
    x0, y0, x1, y1 = x0 - margin, y0 - margin, x1 + margin, y1 + margin
    box_w, box_h = x1 - x0, y1 - y0
    ratios = [_ratio(a) for a in aspects if ":" in a]
    if ratios:
        current = box_w / box_h
        target = min(ratios, key=lambda r: abs(math.log(current / r)))
        if current < target:
            box_w = box_h * target
        else:
            box_h = box_w / target
    box_w, box_h = min(width, round(box_w)), min(height, round(box_h))
    if box_w * box_h >= _CROP_MAX_AREA * width * height:
        return None
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    left = round(min(max(cx - box_w / 2, 0), width - box_w))
    top = round(min(max(cy - box_h / 2, 0), height - box_h))
    return left, top, left + box_w, top + box_h


def paste_edit(full: Image.Image, edited: Image.Image, mask: Image.Image,
               box: tuple[int, int, int, int], *, strict: bool) -> Image.Image:
    """Put an edit of ``box`` back into the full-resolution photo. Only the
    mask area changes, so the crop's rectangle never shows. Not strict: the
    mask is widened a little so the model's own blending at the fabric's edge
    (contact shadows, piping) survives."""
    crop = full.crop(box)
    crop_mask = mask.convert("L").crop(box)
    feather = 2
    if not strict:
        grow = max(4, round(max(crop.size) * 0.005))
        crop_mask = crop_mask.filter(ImageFilter.GaussianBlur(grow)).point(lambda v: 255 if v > 8 else 0)
        feather = grow
    patch = composite_inside_mask(crop, edited, crop_mask, feather_px=feather)
    out = full.convert("RGB").copy()
    out.paste(patch, box[:2])
    return out


def _on(value: str) -> bool:
    return (value or "").strip().lower() in ("1", "true", "on", "yes")


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------
@router.get("/api/retusz/config")
def retusz_config():
    models = _models()
    default = registry.defaults.get(SURFACE, "")
    return {
        "models": list(models.values()),
        "default_model": default if default in models else next(iter(models), ""),
        "upscale_sizes": list(_UPSCALE_SIZES),
        "mask_targets": list(_MASK_TARGETS),
        "products": list(_PRODUCTS),
        # photo: the material has a curated close-up that rides along as the
        # fabric reference; without one the weave comes from text only.
        "materials": [{"id": m["id"], "name_pl": m.get("name_pl", m["id"]),
                       "photo": _material_reference_path(m["id"]) is not None}
                      for m in CATALOG.get("materials", [])],
    }


async def _segment(api_key: str, model: str, base: Image.Image, product: str, target: str,
                   grow_px: int) -> tuple[Image.Image, nb3_client.Nb3Result, str]:
    prompt = build_mask_prompt(product, target)
    body = nb3_client.build_request(
        model=model, prompt=prompt, images=[nb3_client.InputImage(base)],
        image_size=nb3_client.nearest_output_size(*base.size), thinking_level="medium",
    )
    result = await asyncio.to_thread(nb3_client.create_interaction, api_key, body)
    if not result.images:
        raise LookupError("no image")
    mask = nb3_client.binarize_mask(result.images[0], base.size, grow_px=grow_px)
    return mask, result, prompt


def _save_mask(mask: Image.Image) -> Path:
    path = _OUTPUT_DIR / f"{int(time.time())}_{uuid.uuid4().hex[:8]}{_MASK_SUFFIX}"
    mask.save(path, format="PNG", optimize=True)
    return path


@router.post("/api/retusz/mask")
async def retusz_mask(
    api_key: str = Form(""),
    model: str = Form(""),
    product: str = Form("sofa"),
    target: str = Form("upholstery"),
    grow: str = Form("2"),
    image: Optional[UploadFile] = File(None),
):
    model = registry.resolve(model, SURFACE)
    err = _check_common(api_key, model, image)
    if err is not None:
        return err
    target = target if target in _MASK_TARGETS else "upholstery"
    try:
        _path, original = await _load_upload(image, "_retusz")
    except Exception:
        return _validation_error("Nie udało się odczytać zdjęcia.", "BAD_INPUT_IMAGE")
    base = nb3_client.fit_for_mask_edit(nb3_client.opaque(original))
    try:
        grow_px = max(0, min(12, int(grow)))
    except ValueError:
        grow_px = 2
    try:
        mask, result, prompt = await _segment(api_key.strip(), model, base, product, target, grow_px)
    except LookupError:
        return _no_image()
    except Exception as exc:
        return _failure(exc)
    coverage = nb3_client.mask_coverage(mask)
    size = nb3_client.nearest_output_size(*base.size)
    _gid, _master, cost = await asyncio.to_thread(
        _persist, result.images[0], model=model, size=size, prompt=prompt,
        summary=f"Retusz · maska ({target})", sources=[("base_image", base)],
        elapsed_ms=result.elapsed_ms, meta={"nano_sofa_retusz_task": f"mask:{target}"},
    )
    mask_path = await asyncio.to_thread(_save_mask, mask)
    return {
        "success": True,
        "mask_url": f"/api/outputs/{mask_path.name}",
        "mask_ref": mask_path.name,
        "coverage": round(coverage, 4),
        "width": mask.size[0], "height": mask.size[1],
        "cost": cost, "elapsed_ms": result.elapsed_ms, "model": model,
        "warning": ("Maska jest prawie pusta albo prawie pełna — sprawdź ją przed edycją."
                    if coverage < 0.01 or coverage > 0.95 else ""),
    }


@router.post("/api/retusz/recolor")
async def retusz_recolor(
    api_key: str = Form(""),
    model: str = Form(""),
    product: str = Form("sofa"),
    color_id: str = Form(""),
    custom_hex: str = Form(""),
    custom_name: str = Form(""),
    material_id: str = Form(""),
    keep_color: str = Form("0"),
    note: str = Form(""),
    strict: str = Form("1"),
    crop: str = Form("0"),
    mask_ref: str = Form(""),
    output_format: str = Form("jpg"),
    output_quality: str = Form("90"),
    image: Optional[UploadFile] = File(None),
    mask: Optional[UploadFile] = File(None),
    fabric_image: Optional[UploadFile] = File(None),
    fabric_image_2: Optional[UploadFile] = File(None),
):
    model = registry.resolve(model, SURFACE)
    err = _check_common(api_key, model, image)
    if err is not None:
        return err
    material = resolve_material(material_id)
    if material_id and material is None:
        return _validation_error("Nieznana tkanina w katalogu.", "UNKNOWN_MATERIAL")
    if (fabric_image is not None or fabric_image_2 is not None) and material is None:
        return _validation_error(
            "Do własnego zdjęcia tkaniny wybierz też jej typ z katalogu (np. bouclé): "
            "opis i budowa idą z katalogu, wygląd ze zdjęcia.", "MISSING_MATERIAL")
    keep_color_on = _on(keep_color)
    if keep_color_on:
        if material is None:
            return _validation_error(
                "Przy „zachowaj obecny kolor” wybierz tkaninę — zmienia się wtedy tylko struktura.",
                "MISSING_MATERIAL")
        color = {"id": "keep", "name": "obecny kolor", "text": "", "hex": "", "material": ""}
    else:
        color = resolve_color(color_id, custom_hex, custom_name)
        if color is None:
            return _validation_error("Wybierz kolor z katalogu albo podaj własny HEX.", "MISSING_COLOR")
    try:
        _path, original = await _load_upload(image, "_retusz")
    except Exception:
        return _validation_error("Nie udało się odczytać zdjęcia.", "BAD_INPUT_IMAGE")
    full = nb3_client.opaque(original)
    if max(full.size) > _WORK_MAX_EDGE:
        full.thumbnail((_WORK_MAX_EDGE, _WORK_MAX_EDGE), Image.LANCZOS)

    mask_image: Optional[Image.Image] = None
    if mask is not None:
        try:
            _mpath, mask_image = await _load_upload(mask, "_retuszmask")
        except Exception:
            return _validation_error("Nie udało się odczytać maski.", "BAD_MASK")
    elif mask_ref:
        ref = _resolve_mask_ref(mask_ref)
        if ref is None:
            return _validation_error("Maska wygasła — wygeneruj ją ponownie.", "BAD_MASK")
        mask_image = Image.open(ref)
        mask_image.load()
    if mask_image is None:
        return _validation_error("Najpierw wygeneruj albo wgraj maskę.", "MISSING_MASK")
    mask_full = nb3_client.binarize_mask(mask_image, full.size)
    if nb3_client.mask_coverage(mask_full) == 0:
        return _validation_error("Maska jest pusta — nie ma białego obszaru do edycji.", "EMPTY_MASK")

    strict_on = _on(strict)
    box = None
    if _on(crop):
        info = registry.get(model)
        box = await asyncio.to_thread(plan_crop, mask_full, info.aspects if info else ())
    if box is not None:
        # The edit sees only the product, scaled up to the 2K budget.
        base = nb3_client.fit_for_mask_edit(full.crop(box), fill=True)
        binary = nb3_client.binarize_mask(mask_full.crop(box), base.size)
    else:
        base = nb3_client.fit_for_mask_edit(full)
        binary = nb3_client.binarize_mask(mask_image, base.size)

    # Fabric photos: the user's own (e.g. the manufacturer's) override the
    # catalogue's curated pair. 1st = flat close-up, 2nd = the fabric on a fold.
    swatch = behavior = None
    fabric_source = ""
    if material is not None:
        uploads = []
        for upload in (fabric_image, fabric_image_2):
            if upload is None:
                continue
            try:
                _fpath, photo = await _load_upload(upload, "_retuszfabric")
            except Exception:
                return _validation_error("Nie udało się odczytać zdjęcia tkaniny.", "BAD_FABRIC_IMAGE")
            uploads.append(_fabric_photo(photo))
        if uploads:
            swatch = uploads[0]
            behavior = uploads[1] if len(uploads) > 1 else None
            fabric_source = "upload"
        else:
            swatch, behavior = await asyncio.to_thread(fabric_references, material["id"])
            if swatch is None:          # a fold photo alone is not a structure authority
                behavior = None
            fabric_source = "catalog" if swatch is not None else ""

    images = [nb3_client.InputImage(base, "base_image"), nb3_client.InputImage(binary.convert("RGB"), "mask")]
    roles = ["base_image", "mask"]
    fabric_slot = behavior_slot = 0
    if swatch is not None:
        images.append(nb3_client.InputImage(swatch, "", "image/jpeg"))
        roles.append("fabric_reference")
        fabric_slot = len(images)
    if behavior is not None:
        images.append(nb3_client.InputImage(behavior, "", "image/jpeg"))
        roles.append("fabric_behavior")
        behavior_slot = len(images)
    if color["hex"]:
        rgb = tuple(int(color["hex"][i:i + 2], 16) for i in (1, 3, 5))
        images.append(nb3_client.InputImage(Image.new("RGB", (256, 256), rgb)))
        roles.append("color_patch")
    prompt = build_recolor_prompt(
        product=product, color_text=color["text"], hex_value=color["hex"], material=material,
        note=note, keep_color=keep_color_on, fabric_slot=fabric_slot, behavior_slot=behavior_slot,
        structure=material_structure(material["id"]) if material else "")
    size = nb3_client.nearest_output_size(*base.size)
    body = nb3_client.build_request(model=model, prompt=prompt, images=images,
                                    image_size=size, thinking_level="medium")
    try:
        result = await asyncio.to_thread(nb3_client.create_interaction, api_key.strip(), body)
    except Exception as exc:
        return _failure(exc)
    if not result.images:
        return _no_image()
    edited = result.images[0].convert("RGB")
    if box is not None:
        edited = await asyncio.to_thread(paste_edit, full, edited, mask_full, box, strict=strict_on)
    elif strict_on:
        edited = await asyncio.to_thread(composite_inside_mask, base, edited, binary)

    if keep_color_on:
        summary = f"Retusz · tkanina {material['id']}"
    else:
        summary = f"Retusz · kolor {color['name']}" + (f" · {material['id']}" if material else "")
    generation_id, master, cost = await asyncio.to_thread(
        _persist, edited, model=model, size=size, prompt=prompt, summary=summary,
        sources=[(role, img.image) for role, img in zip(roles, images)],
        elapsed_ms=result.elapsed_ms,
        meta={"nano_sofa_retusz_task": "recolor", "nano_sofa_color": color["name"],
              "nano_sofa_color_hex": color["hex"], "nano_sofa_color_id": color["id"],
              "nano_sofa_material": material["id"] if material else "",
              "nano_sofa_retusz_fabric_refs": f"{fabric_source}:{len(roles) - 2 - (1 if color['hex'] else 0)}",
              "nano_sofa_retusz_crop": ",".join(map(str, box)) if box else ""},
    )
    image_url, fmt_used, _ = await _derived_url(master, output_format, _parse_quality(output_quality), False)
    await asyncio.to_thread(_prune_storage)
    return {
        "success": True, "generation_id": generation_id, "image_url": image_url,
        "format": fmt_used, "cost": cost, "elapsed_ms": result.elapsed_ms, "model": model,
        "color": color["name"], "hex": color["hex"], "material": material["id"] if material else "",
        "keep_color": keep_color_on, "fabric_photo": swatch is not None,
        "fabric_source": fabric_source, "fabric_photos": int(swatch is not None) + int(behavior is not None),
        "crop": list(box) if box else None,
        "strict": strict_on, "width": edited.size[0], "height": edited.size[1],
    }


@router.post("/api/retusz/cutout")
async def retusz_cutout(
    api_key: str = Form(""),
    model: str = Form(""),
    product: str = Form("sofa"),
    shadow: str = Form("1"),
    res: str = Form(""),
    output_format: str = Form("png"),
    output_quality: str = Form("90"),
    image: Optional[UploadFile] = File(None),
):
    model = registry.resolve(model, SURFACE)
    err = _check_common(api_key, model, image)
    if err is not None:
        return err
    try:
        _path, original = await _load_upload(image, "_retusz")
    except Exception:
        return _validation_error("Nie udało się odczytać zdjęcia.", "BAD_INPUT_IMAGE")
    base = nb3_client.fit_for_mask_edit(nb3_client.opaque(original))
    size = res if res in ("1K", "2K", "4K") else nb3_client.nearest_output_size(*base.size)
    keep_shadow = shadow.strip().lower() in ("1", "true", "on", "yes")
    prompt = build_cutout_prompt(product, keep_shadow)
    body = nb3_client.build_request(model=model, prompt=prompt, images=[nb3_client.InputImage(base)],
                                    image_size=size, background="transparent", thinking_level="medium")
    try:
        result = await asyncio.to_thread(nb3_client.create_interaction, api_key.strip(), body)
    except Exception as exc:
        return _failure(exc)
    if not result.images:
        return _no_image()
    cut = result.images[0].convert("RGBA")
    generation_id, master, cost = await asyncio.to_thread(
        _persist, cut, model=model, size=size, prompt=prompt, summary="Retusz · packshot bez tła",
        sources=[("base_image", base)], elapsed_ms=result.elapsed_ms,
        meta={"nano_sofa_retusz_task": "cutout"},
    )
    fmt = output_format if output_format in ("png", "webp") else "png"
    image_url, fmt_used, _ = await _derived_url(master, fmt, _parse_quality(output_quality), True)
    await asyncio.to_thread(_prune_storage)
    return {
        "success": True, "generation_id": generation_id, "image_url": image_url,
        "format": fmt_used, "cost": cost, "elapsed_ms": result.elapsed_ms, "model": model,
        "transparent": True, "width": cut.size[0], "height": cut.size[1],
    }


@router.post("/api/retusz/upscale")
async def retusz_upscale(
    api_key: str = Form(""),
    model: str = Form(""),
    size: str = Form("4K"),
    output_format: str = Form("jpg"),
    output_quality: str = Form("92"),
    image: Optional[UploadFile] = File(None),
):
    model = registry.resolve(model, SURFACE)
    err = _check_common(api_key, model, image)
    if err is not None:
        return err
    if size not in _UPSCALE_SIZES:
        return _validation_error("Wybierz 2K, 4K albo 8K.", "BAD_SIZE")
    try:
        _path, original = await _load_upload(image, "_retusz")
    except Exception:
        return _validation_error("Nie udało się odczytać zdjęcia.", "BAD_INPUT_IMAGE")
    source = nb3_client.opaque(original)
    if max(source.size) > _UPSCALE_MAX_INPUT_EDGE:
        scale = _UPSCALE_MAX_INPUT_EDGE / max(source.size)
        source = source.resize((round(source.size[0] * scale), round(source.size[1] * scale)), Image.LANCZOS)
    if size == "8K" and max(source.size) < _UPSCALE_8K_MIN_EDGE:
        return _validation_error(
            "Do 8K potrzebne jest zdjęcie co najmniej ~2K. Najpierw powiększ je do 4K, "
            "a potem wynik do 8K.", "UPSCALE_INPUT_TOO_SMALL")
    # Upscale takes the image only: no prompt, no aspect ratio (Google).
    body = nb3_client.build_request(model=model, images=[nb3_client.InputImage(source)],
                                    image_size=size, task="upscale")
    try:
        result = await asyncio.to_thread(nb3_client.create_interaction, api_key.strip(), body)
    except Exception as exc:
        return _failure(exc)
    if not result.images:
        return _no_image()
    big = result.images[0].convert("RGB")
    generation_id, master, cost = await asyncio.to_thread(
        _persist, big, model=model, size=size, prompt="(upscale)", summary=f"Retusz · upscale {size}",
        sources=[("source", source)], elapsed_ms=result.elapsed_ms,
        meta={"nano_sofa_retusz_task": f"upscale:{size}"},
    )
    image_url, fmt_used, _ = await _derived_url(master, output_format, _parse_quality(output_quality), False)
    await asyncio.to_thread(_prune_storage)
    return {
        "success": True, "generation_id": generation_id, "image_url": image_url,
        "format": fmt_used, "cost": cost, "elapsed_ms": result.elapsed_ms, "model": model,
        "width": big.size[0], "height": big.size[1], "size": size,
    }
