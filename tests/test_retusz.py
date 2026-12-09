"""Retusz (Lab): Nano Banana 3 edits on the Interactions API — mask, recolour,
cut-out, upscale. No network: the Interactions call is served by an
httpx.MockTransport that records every request body."""
from __future__ import annotations

import base64
import io
import json

import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image

NB3 = "gemini-nano-banana-3"


def _png(w=400, h=300, color=(200, 190, 180), mode="RGB") -> bytes:
    buf = io.BytesIO()
    Image.new(mode, (w, h), color).save(buf, format="PNG")
    return buf.getvalue()


def _b64_image(image: Image.Image) -> str:
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode()


def _half_white(w, h) -> Image.Image:
    img = Image.new("L", (w, h), 0)
    img.paste(255, (w // 2, 0, w, h))
    return img.convert("RGB")


@pytest.fixture(autouse=True)
def _studio_importable(server):
    """Importing server.py puts app-v2/ on sys.path, so `studio.*` resolves."""


@pytest.fixture
def client(server):
    return TestClient(server.app)


@pytest.fixture
def nb3(server, tmp_path, monkeypatch):
    """Route Interactions calls to a fake Google and keep outputs in tmp."""
    import studio.retusz as retusz
    from studio import nb3_client

    state = {"bodies": [], "headers": [], "reply": None, "status": 200}

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        state["bodies"].append(body)
        state["headers"].append(dict(request.headers))
        if state["status"] != 200:
            return httpx.Response(state["status"], json=state["reply"])
        image = state["reply"](body) if callable(state["reply"]) else state["reply"]
        return httpx.Response(200, json={
            "id": "int-1", "status": "completed",
            "steps": [{"type": "model_output", "content": [
                {"type": "text", "text": "ok"},
                {"type": "image", "mime_type": "image/png", "data": _b64_image(image)},
            ]}],
        })

    real_create = nb3_client.create_interaction

    def fake_create(api_key, body, client=None):
        return real_create(api_key, body, client=httpx.Client(transport=httpx.MockTransport(handler)))

    monkeypatch.setattr(nb3_client, "create_interaction", fake_create)
    monkeypatch.setattr(retusz, "_OUTPUT_DIR", tmp_path)

    def fake_persist(*, image, generation_id, **_kw):
        path = tmp_path / f"{generation_id}.png"
        image.save(path, format="PNG")
        return path

    async def fake_derived(master, fmt, _q, transparent):
        return f"/api/outputs/{master.name}", ("webp" if fmt == "jpg" and transparent else fmt), False

    monkeypatch.setattr(retusz, "persist_external_render", fake_persist)
    monkeypatch.setattr(retusz, "_derived_url", fake_derived)
    monkeypatch.setattr(retusz, "_prune_storage", lambda: None)
    state["tmp"] = tmp_path
    return state


# ---------------------------------------------------------------------------
# Pure request building / parsing
# ---------------------------------------------------------------------------
def test_upscale_request_has_no_prompt_and_no_aspect():
    from studio import nb3_client

    body = nb3_client.build_request(
        model=NB3, images=[nb3_client.InputImage(Image.new("RGB", (64, 64)))],
        image_size="8K", aspect_ratio="4:3", task="upscale",
    )
    assert [c["type"] for c in body["input"]] == ["image"]
    assert body["response_format"] == {"type": "image", "mime_type": "image/png", "image_size": "8K"}
    assert body["generation_config"] == {"image_config": {"task": "upscale"}}


def test_mask_edit_request_annotates_base_and_mask():
    from studio import nb3_client

    img = Image.new("RGB", (64, 64))
    body = nb3_client.build_request(
        model=NB3, prompt="edit", thinking_level="low",
        images=[nb3_client.InputImage(img, "base_image"), nb3_client.InputImage(img, "mask")],
        background="transparent",
    )
    refs = [c.get("annotations") for c in body["input"] if c["type"] == "image"]
    assert refs == [[{"type": "image_metadata", "reference_type": "base_image"}],
                    [{"type": "image_metadata", "reference_type": "mask"}]]
    assert body["response_format"]["background"] == "transparent"
    # "low" is rejected by NB3 (400) — it is never sent.
    assert "generation_config" not in body


def test_extract_images_reads_every_model_output_and_the_shortcut():
    from studio import nb3_client

    a, b = Image.new("RGB", (8, 8), (255, 0, 0)), Image.new("RGBA", (8, 8), (0, 0, 0, 0))
    payload = {"steps": [
        {"type": "thought", "content": [{"type": "image", "data": _b64_image(a)}]},
        {"type": "model_output", "content": [{"type": "image", "data": _b64_image(a)},
                                              {"type": "image", "data": _b64_image(b)}]},
    ]}
    images = nb3_client.extract_images(payload)
    assert len(images) == 2 and images[1].mode == "RGBA"
    assert len(nb3_client.extract_images({"output_image": {"data": _b64_image(a)}})) == 1
    assert nb3_client.extract_images({"steps": []}) == []


def test_binarize_mask_is_strict_black_and_white_at_base_size():
    from studio import nb3_client

    soft = Image.linear_gradient("L").resize((100, 50))
    mask = nb3_client.binarize_mask(soft, (200, 100))
    assert mask.size == (200, 100) and set(mask.tobytes()) <= {0, 255}
    assert 0.4 < nb3_client.mask_coverage(mask) < 0.6
    grown = nb3_client.binarize_mask(soft, (200, 100), grow_px=4)
    assert nb3_client.mask_coverage(grown) > nb3_client.mask_coverage(mask)


def test_fit_for_mask_edit_respects_the_2k_budget_and_512_floor():
    from studio import nb3_client

    assert max(nb3_client.fit_for_mask_edit(Image.new("RGB", (4000, 3000))).size) == 2048
    assert min(nb3_client.fit_for_mask_edit(Image.new("RGB", (400, 300))).size) == 512
    assert nb3_client.fit_for_mask_edit(Image.new("RGB", (1200, 900))).size == (1200, 900)


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------
def test_config_offers_nb3_with_an_8k_price(client):
    cfg = client.get("/api/retusz/config").json()
    assert cfg["default_model"] == NB3
    nb = next(m for m in cfg["models"] if m["id"] == NB3)
    assert nb["prices"]["8K"] > nb["prices"]["4K"] > 0
    assert cfg["upscale_sizes"] == ["2K", "4K", "8K"]
    assert {m["id"] for m in cfg["materials"]} >= {"boucle"}


def test_page_is_served(client):
    r = client.get("/retusz")
    assert r.status_code == 200 and "retusz" in r.text.lower()


def test_mask_returns_a_reusable_binary_mask(client, nb3):
    nb3["reply"] = lambda body: _half_white(800, 600)
    r = client.post("/api/retusz/mask", data={"api_key": " AIza-x ", "target": "upholstery", "grow": "0"},
                    files={"image": ("s.png", _png(800, 600), "image/png")})
    data = r.json()
    assert data["success"], data
    assert 0.45 < data["coverage"] < 0.55 and data["warning"] == ""
    assert (data["width"], data["height"]) == (800, 600)
    saved = Image.open(nb3["tmp"] / data["mask_ref"])
    assert set(saved.convert("L").tobytes()) <= {0, 255}
    body = nb3["bodies"][0]
    assert body["model"] == NB3
    assert "segmentation mask" in body["input"][0]["text"] and "upholstery fabric" in body["input"][0]["text"]
    assert nb3["headers"][0]["x-goog-api-key"] == "AIza-x"
    assert nb3["headers"][0]["api-revision"]


def test_recolor_edits_only_inside_the_mask(client, nb3):
    nb3["reply"] = lambda body: _half_white(800, 600)
    mask_ref = client.post("/api/retusz/mask", data={"api_key": "k", "grow": "0"},
                           files={"image": ("s.png", _png(800, 600), "image/png")}).json()["mask_ref"]
    # The fake "edit" paints the whole frame red; strict mode must keep the
    # left (black-mask) half at the original pixels.
    nb3["reply"] = lambda body: Image.new("RGB", (800, 600), (255, 0, 0))
    r = client.post("/api/retusz/recolor", data={
        "api_key": "k", "custom_hex": "#3a5f8b", "custom_name": "navy", "material_id": "boucle",
        "mask_ref": mask_ref, "strict": "1", "note": "keep  piping",
    }, files={"image": ("s.png", _png(800, 600), "image/png")})
    data = r.json()
    assert data["success"], data
    assert data["hex"] == "#3A5F8B" and data["material"] == "boucle" and data["strict"]
    out = Image.open(nb3["tmp"] / data["image_url"].rsplit("/", 1)[1]).convert("RGB")
    assert out.getpixel((50, 300)) == (200, 190, 180)      # outside the mask: original
    assert out.getpixel((750, 300)) == (255, 0, 0)         # inside: the edit
    body = nb3["bodies"][-1]
    images = [c for c in body["input"] if c["type"] == "image"]
    assert [c.get("annotations", [{}])[0].get("reference_type") for c in images] == ["base_image", "mask", None]
    prompt = body["input"][0]["text"]
    from studio.catalog import CATALOG
    boucle = next(m for m in CATALOG["materials"] if m["id"] == "boucle")
    assert boucle["noun_en"] in prompt and boucle["texture_en"] in prompt
    assert "#3A5F8B" in prompt and "Additional instruction: keep piping" in prompt


def test_recolor_without_a_mask_or_colour_is_refused(client, nb3):
    files = {"image": ("s.png", _png(), "image/png")}
    r = client.post("/api/retusz/recolor", data={"api_key": "k", "custom_hex": "#112233"}, files=files)
    assert r.json()["error_code"] == "MISSING_MASK"
    r = client.post("/api/retusz/recolor", data={"api_key": "k", "mask_ref": "x_mask.png"}, files=files)
    assert r.json()["error_code"] == "MISSING_COLOR"
    r = client.post("/api/retusz/recolor", data={"api_key": "k", "custom_hex": "#112233",
                                                 "mask_ref": "../../etc/passwd"}, files=files)
    assert r.json()["error_code"] == "BAD_MASK"
    r = client.post("/api/retusz/recolor", data={"api_key": "k", "model": "gemini-nano-banana-2.1",
                                                 "custom_hex": "#112233"}, files=files)
    assert r.json()["error_code"] == "UNKNOWN_MODEL"
    r = client.post("/api/retusz/recolor", data={"custom_hex": "#112233"}, files=files)
    assert r.json()["error_code"] == "MISSING_API_KEY"
    assert nb3["bodies"] == []


def test_recolor_accepts_an_uploaded_mask(client, nb3):
    nb3["reply"] = lambda body: Image.new("RGB", (800, 600), (0, 0, 255))
    mask = io.BytesIO()
    _half_white(400, 300).save(mask, format="PNG")
    r = client.post("/api/retusz/recolor", data={"api_key": "k", "custom_hex": "#000080"},
                    files={"image": ("s.png", _png(800, 600), "image/png"),
                           "mask": ("m.png", mask.getvalue(), "image/png")})
    assert r.json()["success"]
    sent_mask = [c for c in nb3["bodies"][0]["input"] if c.get("annotations")][1]
    decoded = Image.open(io.BytesIO(base64.b64decode(sent_mask["data"])))
    assert decoded.size == (800, 600)    # resized to the base, as the API requires


def test_cutout_asks_for_a_transparent_png(client, nb3):
    nb3["reply"] = lambda body: Image.new("RGBA", (800, 600), (10, 10, 10, 0))
    r = client.post("/api/retusz/cutout", data={"api_key": "k", "product": "bed", "shadow": "0",
                                               "output_format": "jpg"},
                    files={"image": ("s.png", _png(800, 600), "image/png")})
    data = r.json()
    assert data["success"] and data["transparent"] and data["format"] in ("png", "webp")
    body = nb3["bodies"][0]
    assert body["response_format"]["background"] == "transparent"
    assert "upholstered bed" in body["input"][0]["text"]
    assert "white background" not in body["input"][0]["text"]


def test_upscale_8k_needs_a_2k_input(client, nb3):
    r = client.post("/api/retusz/upscale", data={"api_key": "k", "size": "8K"},
                    files={"image": ("s.png", _png(1024, 768), "image/png")})
    assert r.json()["error_code"] == "UPSCALE_INPUT_TOO_SMALL" and nb3["bodies"] == []

    nb3["reply"] = lambda body: Image.new("RGB", (4096, 3072))
    r = client.post("/api/retusz/upscale", data={"api_key": "k", "size": "4K"},
                    files={"image": ("s.png", _png(1024, 768), "image/png")})
    data = r.json()
    assert data["success"] and (data["width"], data["height"]) == (4096, 3072)
    body = nb3["bodies"][0]
    assert [c["type"] for c in body["input"]] == ["image"]
    assert body["generation_config"]["image_config"]["task"] == "upscale"
    assert data["cost"] == pytest.approx(0.113)


@pytest.mark.parametrize("status,payload,code", [
    (401, {"error": {"code": 401, "message": "API key not valid", "status": "UNAUTHENTICATED"}}, "AUTH_INVALID_KEY"),
    (402, {"error": {"code": 402, "message": "Insufficient funds"}}, "BILLING_REQUIRED"),
    (429, {"error": {"code": 429, "message": "quota", "status": "RESOURCE_EXHAUSTED"}}, "RATE_LIMITED"),
    (400, {"error": {"code": 400, "message": "mask must be PNG", "status": "INVALID_ARGUMENT"}}, "INVALID_REQUEST"),
])
def test_google_errors_are_classified(client, nb3, status, payload, code):
    nb3["status"], nb3["reply"] = status, payload
    r = client.post("/api/retusz/cutout", data={"api_key": "k"},
                    files={"image": ("s.png", _png(), "image/png")})
    data = r.json()
    assert data["error_code"] == code and r.status_code >= 400
    assert data["error"]


def test_no_image_in_the_answer_is_a_content_block():
    def empty(request):
        return httpx.Response(200, json={"id": "x", "steps": [{"type": "model_output", "content": [
            {"type": "text", "text": "I can't help with that."}]}]})

    from studio import nb3_client
    result = nb3_client.create_interaction("k", {}, client=httpx.Client(transport=httpx.MockTransport(empty)))
    assert result.images == []
