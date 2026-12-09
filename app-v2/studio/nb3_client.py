"""Nano Banana 3 editing calls on Google's Interactions API (the Retusz page).

Nano Banana 3 also runs on the studio's ``generate_content`` path
(app/core/generator.py), but its new editing tasks are only exposed on the
Interactions API (``POST /v1beta/interactions``):

- hard mask edits: an input image annotated ``base_image`` plus a binary PNG
  annotated ``mask`` (white > 127 = editable, black = preserved);
- transparent output: ``response_format.background = "transparent"``;
- upscaling: ``generation_config.image_config.task = "upscale"``, image-only
  input, no ``aspect_ratio``; 8K needs an input of roughly 2K or more.

The pinned google-genai (2.0.0) does not know these fields yet, so this module
speaks REST through httpx with the same per-request key the rest of the app
uses (users paste it in the browser; the server never stores it). HTTP errors
are re-raised as ``google.genai.errors.APIError`` so
``generator.classify_exception`` gives the same Polish messages as the studio.

Sources (2026-12-09): ai.google.dev / aistudio.google.com image-generation
guide, Google Cloud "Developer's guide to Nano Banana 3", google-genai 3.8.0
type definitions (ImageMetadata.reference_type, ImageConfig.task,
ImageResponseFormat.background / image_size "8K").
"""

from __future__ import annotations

import base64
import io
import os
import time
from dataclasses import dataclass, field
from typing import Any, Optional

import httpx
from PIL import Image

from studio.paths import logger

API_URL = "https://generativelanguage.googleapis.com/v1beta/interactions"
API_REVISION = "2026-05-20"
# Google: set the client timeout to at least 300 s for 4K / 8K and layer work.
TIMEOUT_S = float(os.environ.get("RETUSZ_TIMEOUT_S", "300"))
# Mask edits: the base image must fit the 2K patch budget (and be >= 512 px).
MASK_EDIT_MAX_EDGE = 2048
MASK_EDIT_MIN_EDGE = 512
THINKING_LEVELS = ("minimal", "medium", "high")   # "low" → 400 on this model
OUTPUT_SIZES = ("1K", "2K", "4K", "8K")


@dataclass
class InputImage:
    """One image block of the request, with its optional editing role."""

    image: Image.Image
    role: str = ""            # "" | "base_image" | "mask"
    mime: str = "image/png"


@dataclass
class Nb3Result:
    images: list[Image.Image]
    interaction_id: str = ""
    elapsed_ms: int = 0
    usage: dict[str, Any] = field(default_factory=dict)


def encode_image(image: Image.Image, mime: str = "image/png") -> str:
    buffer = io.BytesIO()
    if mime == "image/jpeg":
        image.convert("RGB").save(buffer, format="JPEG", quality=95)
    else:
        image.save(buffer, format="PNG")
    return base64.b64encode(buffer.getvalue()).decode()


def build_request(
    *,
    model: str,
    prompt: str = "",
    images: list[InputImage] = (),
    image_size: str = "",
    aspect_ratio: str = "",
    background: str = "",
    task: str = "",
    thinking_level: str = "",
) -> dict[str, Any]:
    """The JSON body of one ``interactions.create`` call. Pure: no I/O."""
    content: list[dict[str, Any]] = []
    if prompt:
        content.append({"type": "text", "text": prompt})
    for item in images:
        block: dict[str, Any] = {
            "type": "image",
            "mime_type": item.mime,
            "data": encode_image(item.image, item.mime),
        }
        if item.role:
            block["annotations"] = [{"type": "image_metadata", "reference_type": item.role}]
        content.append(block)

    response_format: dict[str, Any] = {"type": "image", "mime_type": "image/png"}
    if image_size:
        response_format["image_size"] = image_size
    if aspect_ratio and task != "upscale":     # upscale must not set aspect_ratio
        response_format["aspect_ratio"] = aspect_ratio
    if background:
        response_format["background"] = background

    body: dict[str, Any] = {"model": model, "input": content, "response_format": response_format}
    generation_config: dict[str, Any] = {}
    if thinking_level in THINKING_LEVELS:
        generation_config["thinking_level"] = thinking_level
    if task:
        generation_config["image_config"] = {"task": task}
    if generation_config:
        body["generation_config"] = generation_config
    return body


def extract_images(payload: dict[str, Any]) -> list[Image.Image]:
    """Every image the model produced, in order: ``model_output`` steps first
    (layer decompositions return several), then the ``output_image`` shortcut."""
    blocks: list[dict[str, Any]] = []
    for step in payload.get("steps") or []:
        if isinstance(step, dict) and step.get("type") == "model_output":
            for item in step.get("content") or []:
                if isinstance(item, dict) and item.get("type") == "image" and item.get("data"):
                    blocks.append(item)
    if not blocks and isinstance(payload.get("output_image"), dict):
        blocks.append(payload["output_image"])
    images = []
    for block in blocks:
        try:
            image = Image.open(io.BytesIO(base64.b64decode(block["data"])))
            image.load()
            images.append(image)
        except Exception as exc:   # one bad block must not hide the others
            logger.warning("NB3: undecodable image block skipped: %s", exc)
    return images


def _raise_api_error(response: httpx.Response) -> None:
    from google.genai import errors as genai_errors

    try:
        body = response.json()
    except ValueError:
        body = {"error": {"code": response.status_code, "message": response.text[:500]}}
    raise genai_errors.APIError(response.status_code, body)


def create_interaction(api_key: str, body: dict[str, Any], *,
                       client: Optional[httpx.Client] = None) -> Nb3Result:
    """POST one interaction and return its images. Raises APIError on an
    HTTP error and httpx errors on network failure — callers classify both
    with ``generator.classify_exception``."""
    headers = {
        "x-goog-api-key": api_key,
        "Api-Revision": API_REVISION,
        "Content-Type": "application/json",
    }
    started = time.monotonic()
    owned = client is None
    client = client or httpx.Client(timeout=TIMEOUT_S)
    try:
        response = client.post(API_URL, json=body, headers=headers)
    finally:
        if owned:
            client.close()
    elapsed_ms = int((time.monotonic() - started) * 1000)
    if response.status_code >= 400:
        _raise_api_error(response)
    payload = response.json()
    return Nb3Result(
        images=extract_images(payload),
        interaction_id=str(payload.get("id") or ""),
        elapsed_ms=elapsed_ms,
        usage=payload.get("usage") or {},
    )


# ---------------------------------------------------------------------------
# Image preparation helpers (pure PIL)
# ---------------------------------------------------------------------------
def opaque(image: Image.Image) -> Image.Image:
    """Mask edits need an opaque base: flatten any alpha onto white."""
    if image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info):
        rgba = image.convert("RGBA")
        flat = Image.new("RGB", rgba.size, (255, 255, 255))
        flat.paste(rgba, mask=rgba.split()[3])
        return flat
    return image.convert("RGB")


def fit_for_mask_edit(image: Image.Image, *, fill: bool = False,
                      max_upscale: float = 4.0) -> Image.Image:
    """Scale the base into the 2K patch budget (longest edge <= 2048) and up
    to the 512 px floor on the shortest edge. ``fill`` also scales a smaller
    picture UP to the 2K budget (at most ``max_upscale``×): a crop around the
    product then gets the whole budget, so the new weave is rendered with
    more pixels per loop / rib."""
    width, height = image.size
    scale = 1.0
    if max(width, height) > MASK_EDIT_MAX_EDGE or fill:
        scale = min(MASK_EDIT_MAX_EDGE / max(width, height), max_upscale)
    if min(width, height) * scale < MASK_EDIT_MIN_EDGE:
        scale = MASK_EDIT_MIN_EDGE / min(width, height)
    if scale == 1.0:
        return image
    size = (max(1, round(width * scale)), max(1, round(height * scale)))
    return image.resize(size, Image.LANCZOS)


def binarize_mask(mask: Image.Image, size: tuple[int, int], *, grow_px: int = 0) -> Image.Image:
    """A strict black/white mask at exactly ``size`` (the base image's size):
    luminance > 127 → white (editable). ``grow_px`` dilates the white area so
    the fabric edge is inside the edit region. Fully-transparent pixels of an
    RGBA mask count as black."""
    from PIL import ImageFilter

    if mask.mode in ("RGBA", "LA"):
        rgba = mask.convert("RGBA")
        flat = Image.new("RGB", rgba.size, (0, 0, 0))
        flat.paste(rgba, mask=rgba.split()[3])
        mask = flat
    gray = mask.convert("L")
    if gray.size != size:
        gray = gray.resize(size, Image.BILINEAR)
    binary = gray.point(lambda v: 255 if v > 127 else 0, mode="L")
    if grow_px > 0:
        binary = binary.filter(ImageFilter.MaxFilter(grow_px * 2 + 1))
    return binary


def mask_coverage(mask: Image.Image) -> float:
    """Share of white (editable) pixels, 0..1."""
    histogram = mask.convert("L").histogram()
    total = sum(histogram) or 1
    return sum(histogram[128:]) / total


def nearest_output_size(width: int, height: int) -> str:
    """The NB3 size tier that matches a picture's longest edge."""
    edge = max(width, height)
    if edge <= 1200:
        return "1K"
    if edge <= 2400:
        return "2K"
    if edge <= 4800:
        return "4K"
    return "8K"
