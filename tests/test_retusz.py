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


def _box_mask(w, h, box) -> bytes:
    img = Image.new("L", (w, h), 0)
    img.paste(255, box)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _role(block):
    return (block.get("annotations") or [{}])[0].get("reference_type")


def _decode(block) -> Image.Image:
    return Image.open(io.BytesIO(base64.b64decode(block["data"])))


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
    # base, mask, the bouclé close-up, bouclé on a fold, the colour patch (last)
    assert [_role(c) for c in images] == ["base_image", "mask", None, None, None]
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


# ---------------------------------------------------------------------------
# Fabric change: close-up reference, construction wording, keep-colour, crop
# ---------------------------------------------------------------------------
def _recolor(client, data, image=(800, 600), mask_box=(400, 0, 800, 600)):
    w, h = image
    return client.post("/api/retusz/recolor", data={"api_key": "k", **data}, files={
        "image": ("s.png", _png(w, h), "image/png"),
        "mask": ("m.png", _box_mask(w, h, mask_box), "image/png"),
    })


def test_config_says_which_fabrics_have_a_close_up(client):
    materials = {m["id"]: m for m in client.get("/api/retusz/config").json()["materials"]}
    assert materials["boucle"]["photo"] and materials["corduroy"]["photo"]
    assert materials["chenille"]["photo"] is False


@pytest.mark.parametrize("material,phrase,on_fold", [
    ("boucle", "irregular clustering of the loops", "Copy ONLY how the looped surface behaves"),
    ("corduroy", "Copy ONLY its rib construction", None),                 # no fold photo
    ("cremona", "Copy ONLY its microscopic yarn construction", "Copy ONLY its optical behaviour"),
])
def test_fabric_photos_ride_along_with_the_studio_wording(client, nb3, material, phrase, on_fold):
    from studio.catalog import CATALOG
    entry = next(m for m in CATALOG["materials"] if m["id"] == material)
    nb3["reply"] = lambda body: Image.new("RGB", (800, 600), (255, 0, 0))
    data = _recolor(client, {"custom_hex": "#3a5f8b", "material_id": material}).json()
    assert data["success"] and data["fabric_photo"] and data["fabric_source"] == "catalog", data
    images = [c for c in nb3["bodies"][-1]["input"] if c["type"] == "image"]
    extra = 2 if on_fold else 1
    assert [_role(c) for c in images] == ["base_image", "mask"] + [None] * (extra + 1)
    assert data["fabric_photos"] == extra
    swatch = _decode(images[2])
    assert images[2]["mime_type"] == "image/jpeg" and max(swatch.size) <= 1536
    assert _decode(images[-1]).getpixel((0, 0)) == (0x3A, 0x5F, 0x8B)   # the patch stays last
    prompt = nb3["bodies"][-1]["input"][0]["text"]
    assert "FABRIC REFERENCE (image 3" in prompt and phrase in prompt
    if on_fold:
        assert "FABRIC LIGHT-RESPONSE AUTHORITY (image 4)" in prompt and on_fold in prompt
    else:
        assert "LIGHT-RESPONSE" not in prompt
    assert entry["noun_en"] in prompt and entry["texture_en"] in prompt
    # The old sentence pinned the new weave to the OLD fabric's scale.
    assert "same scale the original fabric has" not in prompt
    # avoid_en comes last, after any note.
    last = prompt.splitlines()[-1]
    assert last.startswith("The new fabric must not look like any of these:")
    assert entry["avoid_en"][0] in last


def test_fabric_without_a_close_up_is_text_only(client, nb3):
    nb3["reply"] = lambda body: Image.new("RGB", (800, 600), (255, 0, 0))
    data = _recolor(client, {"custom_hex": "#3a5f8b", "material_id": "chenille"}).json()
    assert data["success"] and data["fabric_photo"] is False
    images = [c for c in nb3["bodies"][-1]["input"] if c["type"] == "image"]
    assert [_role(c) for c in images] == ["base_image", "mask", None]
    prompt = nb3["bodies"][-1]["input"][0]["text"]
    assert "FABRIC REFERENCE" not in prompt and "woven textured chenille fabric" in prompt
    assert "must not look like" not in prompt          # chenille has no avoid_en


def test_colour_only_edit_keeps_the_fabric_and_sends_no_close_up(client, nb3):
    nb3["reply"] = lambda body: Image.new("RGB", (800, 600), (255, 0, 0))
    data = _recolor(client, {"custom_hex": "#3a5f8b"}).json()
    assert data["success"] and not data["fabric_photo"] and data["material"] == ""
    images = [c for c in nb3["bodies"][-1]["input"] if c["type"] == "image"]
    assert [_role(c) for c in images] == ["base_image", "mask", None]
    prompt = nb3["bodies"][-1]["input"][0]["text"]
    assert "Keep the existing fabric exactly" in prompt and "FABRIC REFERENCE" not in prompt


def test_keep_colour_changes_only_the_weave(client, nb3):
    nb3["reply"] = lambda body: Image.new("RGB", (800, 600), (255, 0, 0))
    data = _recolor(client, {"keep_color": "1", "material_id": "corduroy",
                             "custom_hex": "#ff0000"}).json()       # a stray hex is ignored
    assert data["success"] and data["keep_color"] and data["hex"] == "", data
    assert data["color"] == "obecny kolor" and data["material"] == "corduroy"
    images = [c for c in nb3["bodies"][-1]["input"] if c["type"] == "image"]
    assert [_role(c) for c in images] == ["base_image", "mask", None]     # no colour patch
    prompt = nb3["bodies"][-1]["input"][0]["text"]
    assert "Keep the upholstery's current colour exactly" in prompt
    assert "New upholstery colour" not in prompt and "flat patch" not in prompt
    assert "the colour is the photograph's current upholstery colour" in prompt


def test_keep_colour_without_a_fabric_is_refused(client, nb3):
    r = _recolor(client, {"keep_color": "1"})
    assert r.json()["error_code"] == "MISSING_MATERIAL" and nb3["bodies"] == []


def test_crop_edits_a_box_around_the_mask_at_the_2k_budget(client, nb3):
    # A 3000×2000 photo with the sofa in the middle: the edit gets a crop
    # around it scaled to 2048 px, and the answer goes back at full size.
    def reply(body):
        base = _decode(next(c for c in body["input"] if _role(c) == "base_image"))
        return Image.new("RGB", base.size, (255, 0, 0))
    nb3["reply"] = reply
    data = _recolor(client, {"custom_hex": "#3a5f8b", "material_id": "boucle", "crop": "1"},
                    image=(3000, 2000), mask_box=(900, 700, 2100, 1400)).json()
    assert data["success"], data
    assert (data["width"], data["height"]) == (3000, 2000)
    x0, y0, x1, y1 = data["crop"]
    assert 0 <= x0 < 900 and 0 <= y0 < 700 and 2100 < x1 <= 3000 and 1400 < y1 <= 2000
    assert abs((x1 - x0) / (y1 - y0) - 3 / 2) < 0.01          # snapped to a model aspect
    images = [c for c in nb3["bodies"][-1]["input"] if c["type"] == "image"]
    base, mask = _decode(images[0]), _decode(images[1])
    assert max(base.size) == 2048 and mask.size == base.size
    out = Image.open(nb3["tmp"] / data["image_url"].rsplit("/", 1)[1]).convert("RGB")
    assert out.getpixel((1500, 1050)) == (255, 0, 0)            # inside the mask: the edit
    assert out.getpixel((880, 1050)) == (200, 190, 180)         # inside the crop, outside the mask
    assert out.getpixel((100, 100)) == (200, 190, 180)          # outside the crop


def test_crop_off_or_a_mask_that_fills_the_frame_edits_the_whole_photo(client, nb3):
    nb3["reply"] = lambda body: Image.new("RGB", (2048, 1365), (255, 0, 0))
    data = _recolor(client, {"custom_hex": "#3a5f8b"}, image=(3000, 2000),
                    mask_box=(900, 700, 2100, 1400)).json()
    assert data["crop"] is None and max(data["width"], data["height"]) == 2048
    data = _recolor(client, {"custom_hex": "#3a5f8b", "crop": "1"}, image=(3000, 2000),
                    mask_box=(50, 50, 2950, 1950)).json()
    assert data["crop"] is None


def test_plan_crop_stays_inside_the_frame():
    import studio.retusz as retusz

    mask = Image.new("L", (1000, 800), 0)
    mask.paste(255, (0, 600, 300, 800))                 # bottom-left corner
    box = retusz.plan_crop(mask, ["1:1", "4:3", "16:9"])
    x0, y0, x1, y1 = box
    assert x0 == 0 and y1 == 800 and x1 <= 1000 and y0 >= 0
    assert x1 >= 300 and y0 <= 600
    assert retusz.plan_crop(Image.new("L", (100, 100), 0), ["1:1"]) is None


def test_paste_edit_not_strict_keeps_the_models_edge_blend_but_no_rectangle():
    import studio.retusz as retusz

    full = Image.new("RGB", (1000, 800), (200, 190, 180))
    mask = Image.new("L", (1000, 800), 0)
    mask.paste(255, (400, 300, 600, 500))
    edited = Image.new("RGB", (300, 300), (255, 0, 0))
    box = (350, 250, 650, 550)
    strict = retusz.paste_edit(full, edited, mask, box, strict=True)
    loose = retusz.paste_edit(full, edited, mask, box, strict=False)
    assert strict.getpixel((392, 400)) == (200, 190, 180)   # just outside the mask
    assert loose.getpixel((396, 400)) != (200, 190, 180)    # widened edge blend
    assert loose.getpixel((360, 260)) == (200, 190, 180)    # crop corner: no rectangle
    assert strict.size == loose.size == (1000, 800)


def test_own_fabric_photos_replace_the_catalogue_pair(client, nb3):
    nb3["reply"] = lambda body: Image.new("RGB", (800, 600), (255, 0, 0))
    flat = _png(2000, 2000, (230, 225, 210))
    fold = _png(1800, 1500, (120, 110, 100))
    r = client.post("/api/retusz/recolor", data={"api_key": "k", "keep_color": "1", "material_id": "boucle"},
                    files={"image": ("s.png", _png(800, 600), "image/png"),
                           "mask": ("m.png", _box_mask(800, 600, (400, 0, 800, 600)), "image/png"),
                           "fabric_image": ("f1.png", flat, "image/png"),
                           "fabric_image_2": ("f2.png", fold, "image/png")})
    data = r.json()
    assert data["success"] and data["fabric_source"] == "upload" and data["fabric_photos"] == 2, data
    images = [c for c in nb3["bodies"][-1]["input"] if c["type"] == "image"]
    assert len(images) == 4                                   # no colour patch in keep-colour
    close = lambda a, b: all(abs(x - y) <= 3 for x, y in zip(a, b))     # sent as JPEG
    assert close(_decode(images[2]).getpixel((5, 5)), (230, 225, 210)) and max(_decode(images[2]).size) == 1536
    assert close(_decode(images[3]).getpixel((5, 5)), (120, 110, 100))
    prompt = nb3["bodies"][-1]["input"][0]["text"]
    assert "FABRIC REFERENCE (image 3" in prompt and "FABRIC LIGHT-RESPONSE AUTHORITY (image 4)" in prompt


def test_own_fabric_photo_needs_a_fabric_type(client, nb3):
    r = client.post("/api/retusz/recolor", data={"api_key": "k", "custom_hex": "#3a5f8b"},
                    files={"image": ("s.png", _png(800, 600), "image/png"),
                           "mask": ("m.png", _box_mask(800, 600, (400, 0, 800, 600)), "image/png"),
                           "fabric_image": ("f1.png", _png(), "image/png")})
    assert r.json()["error_code"] == "MISSING_MATERIAL" and nb3["bodies"] == []
