"""Pretend answers of Google, OpenRouter and OpenAI, for tests and local work.

Switched on with ``FAKE_AI=1``. Only the outside calls are replaced: prompts,
reference handling, masks, corrections, prices and files are the real code.

To rehearse a failure, put ``[[fail:CODE]]`` into any text field or into the name
of a photo; ``[[fail-once:CODE]]`` fails the first time only.
"""

from __future__ import annotations

import base64
import hashlib
import io
import re
import threading
import time
from pathlib import Path
from types import SimpleNamespace
from typing import Any

from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter

from nano.settings import get_settings

_FAIL = re.compile(r"\[\[(fail|fail-once):([A-Z_]+)\]\]")
_failed_once: set[str] = set()
_lock = threading.Lock()
_VIDEO = Path(__file__).with_name("fake_video.mp4")


def planned_failure(form: dict[str, str], names: list[str]) -> Any:
    from app.core.generator import _ERROR_CATALOG

    from nano.engine.adapter import Answer

    for text in [*form.values(), *names]:
        match = _FAIL.search(text)
        if not match:
            continue
        kind, code = match.groups()
        with _lock:
            if kind == "fail-once" and text in _failed_once:
                continue
            _failed_once.add(text)
        time.sleep(get_settings().fake_ai_delay_s)
        status, retryable, message, detail = _ERROR_CATALOG.get(code, (500, False, "Udawany błąd.", "fake"))
        return Answer(
            status, {"error": message, "error_code": code, "retryable": retryable, "detail_en": f"fake: {detail}"}
        )
    return None


def _size(aspect: str, resolution: str) -> tuple[int, int]:
    edge = {"1K": 1024, "2K": 2048, "4K": 3072}.get(resolution or "1K", 1024)
    try:
        w, h = (float(x) for x in (aspect or "4:3").split(":"))
    except ValueError:
        w, h = 4.0, 3.0
    scale = edge / max(w, h)
    return max(64, round(w * scale)), max(64, round(h * scale))


def _drawn_sofa(seed: str, size: tuple[int, int]) -> Image.Image:
    """A sofa-like shape on a pale backdrop; the seed picks its colour."""
    digest = hashlib.sha256(seed.encode()).digest()
    colour = tuple(70 + digest[i] % 130 for i in range(3))
    width, height = size
    image = Image.new("RGB", size, (243, 240, 232))
    draw = ImageDraw.Draw(image)
    dark = tuple(max(0, c - 35) for c in colour)

    def box(x0: float, y0: float, x1: float, y1: float, fill: tuple[int, ...]) -> None:
        draw.rounded_rectangle((x0 * width, y0 * height, x1 * width, y1 * height), width * 0.02, fill=fill)

    draw.ellipse((0.12 * width, 0.78 * height, 0.88 * width, 0.9 * height), fill=(214, 209, 198))
    box(0.14, 0.34, 0.86, 0.66, dark)
    box(0.1, 0.45, 0.2, 0.82, colour)
    box(0.8, 0.45, 0.9, 0.82, colour)
    box(0.19, 0.55, 0.81, 0.82, colour)
    return image


def _png(image: Image.Image) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, "PNG", compress_level=1)
    return buffer.getvalue()


def _tinted(source: Image.Image, seed: str, size: tuple[int, int]) -> Image.Image:
    """The input photo with another colour cast: stands for a recolour."""
    digest = hashlib.sha256(seed.encode()).digest()
    colour = tuple(60 + digest[i] % 150 for i in range(3))
    picture = source.convert("RGB").resize(size, Image.Resampling.LANCZOS)
    tint = ImageChops.multiply(picture, Image.new("RGB", size, colour))
    mask = _subject_mask(picture).filter(ImageFilter.GaussianBlur(2))
    return Image.composite(Image.blend(picture, tint, 0.75), picture, mask)


def _subject_mask(picture: Image.Image) -> Image.Image:
    """White where the picture differs from its own border."""
    rgb = picture.convert("RGB")
    backdrop = rgb.resize((1, 1), box=(0, 0, rgb.width, max(1, rgb.height // 12))).resize(rgb.size)
    difference = ImageChops.difference(rgb, backdrop).convert("L")
    return difference.point(lambda v: 255 if v > 36 else 0).filter(ImageFilter.MedianFilter(5))


# -- Google, generate_content (studio, editorial, Meli) -------------------------
class _FakeModels:
    def generate_content(self, *, model: str, contents: list[Any], config: Any) -> Any:
        time.sleep(get_settings().fake_ai_delay_s)
        parts = contents[-1].parts
        prompt = next((p.text for p in parts if p.text), "")
        pictures = [p.inline_data.data for p in parts if p.inline_data and p.inline_data.data]
        image_config = config.image_config
        size = _size(image_config.aspect_ratio, image_config.image_size or "1K")
        first = Image.open(io.BytesIO(pictures[0])) if pictures else None
        image = _tinted(first, prompt, size) if first else _drawn_sofa(prompt, size)
        part = SimpleNamespace(inline_data=SimpleNamespace(data=_png(image)), text=None)
        return SimpleNamespace(candidates=[SimpleNamespace(content=SimpleNamespace(parts=[part]))])

    def generate_videos(self, **_kwargs: Any) -> Any:
        time.sleep(get_settings().fake_ai_delay_s)
        video = SimpleNamespace(video_bytes=_VIDEO.read_bytes(), mime_type="video/mp4")
        response = SimpleNamespace(generated_videos=[SimpleNamespace(video=video)])
        return SimpleNamespace(done=True, response=response, error=None)

    def list(self, **_kwargs: Any) -> list[Any]:
        return []


class _FakeInteractions:
    """The other way Google makes films (Omni)."""

    def create(self, **_kwargs: Any) -> Any:
        time.sleep(get_settings().fake_ai_delay_s)
        film = SimpleNamespace(type="video", mime_type="video/mp4", data=base64.b64encode(_VIDEO.read_bytes()))
        return SimpleNamespace(id="fake", status="completed", steps=[SimpleNamespace(content=film)])


class FakeGoogleClient:
    def __init__(self, **_kwargs: Any) -> None:
        self.models = _FakeModels()
        self.interactions = _FakeInteractions()


def _with_shadow(base: Image.Image, mask: Image.Image) -> Image.Image:
    """A soft dark patch on the floor under the part the mask protects."""
    x0, _y0, x1, y1 = ImageChops.invert(mask).getbbox() or (0, 0, *base.size)
    shade = Image.new("L", base.size, 0)
    depth = max(8, base.height // 14)
    ImageDraw.Draw(shade).ellipse((x0, y1 - depth, x1, y1 + depth), fill=170)
    shade = shade.filter(ImageFilter.GaussianBlur(max(4, base.width // 90)))
    return Image.composite(ImageEnhance.Brightness(base).enhance(0.35), base, shade)


# -- Google, Interactions API (Retusz, Meli Tła) ---------------------------------
def _fake_interaction(_key: str, body: dict[str, Any], *, client: Any = None) -> Any:
    from studio import nb3_client

    started = time.monotonic()
    time.sleep(get_settings().fake_ai_delay_s)
    prompt = "".join(b.get("text", "") for b in body["input"])
    pictures = [
        (
            (b.get("annotations") or [{}])[0].get("reference_type", ""),
            Image.open(io.BytesIO(base64.b64decode(b["data"]))),
        )
        for b in body["input"]
        if b["type"] == "image"
    ]
    base = pictures[0][1].convert("RGB")
    mask = next((image.convert("L") for role, image in pictures if role == "mask"), None)
    if "segmentation mask" in prompt[:80].lower():
        image = _subject_mask(base).convert("RGB")
    elif body.get("generation_config", {}).get("image_config", {}).get("task") == "upscale":
        image = base.resize((base.width * 2, base.height * 2), Image.Resampling.BICUBIC)
    elif body["response_format"].get("background") == "transparent":
        image = base.convert("RGBA")
        image.putalpha(_subject_mask(base))
    elif mask is not None:
        changed = _with_shadow(base, mask)
        if "Furnish the wooden bed" in prompt or "Edit the upholstery" in prompt:
            changed = _tinted(base, prompt[:400], base.size)
        image = Image.composite(changed, base, mask.resize(base.size))
    else:
        image = _tinted(base, prompt, base.size)
    return nb3_client.Nb3Result(images=[image], elapsed_ms=int((time.monotonic() - started) * 1000))


# -- OpenRouter and OpenAI -------------------------------------------------------
class _FakeHttp:
    """Stands in for the ``httpx`` name inside one engine module."""

    def __init__(self, real: Any) -> None:
        self.HTTPError = real.HTTPError
        self._response = real.Response

    def post(self, _url: str, **kwargs: Any) -> Any:
        time.sleep(get_settings().fake_ai_delay_s)
        body = kwargs.get("json") or kwargs.get("data") or {}
        size = _size(str(body.get("aspect_ratio") or "4:3"), str(body.get("resolution") or "1K"))
        if "x" in str(body.get("size") or ""):
            size = tuple(int(v) for v in str(body["size"]).split("x"))  # type: ignore[assignment]
        first = None
        if kwargs.get("files"):
            first = kwargs["files"][0][1][1]
        elif body.get("input_references"):
            first = base64.b64decode(body["input_references"][0]["image_url"]["url"].split(",", 1)[1])
        prompt = str(body.get("prompt") or "")
        image = _tinted(Image.open(io.BytesIO(first)), prompt, size) if first else _drawn_sofa(prompt, size)
        usage = {"cost": 0.05, "input_tokens": 500, "output_tokens": 1500}
        return self._response(
            200, json={"data": [{"b64_json": base64.b64encode(_png(image)).decode()}], "usage": usage}
        )


def install() -> None:
    from google import genai
    from studio import nb3_client, openai_images, openrouter

    genai.Client = FakeGoogleClient  # type: ignore[assignment, misc]
    nb3_client.create_interaction = _fake_interaction
    openrouter.httpx = _FakeHttp(openrouter.httpx)
    openai_images.httpx = _FakeHttp(openai_images.httpx)
