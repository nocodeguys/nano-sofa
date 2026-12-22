"""Meli Tła (Lab): bed masks, one background for many packshots, bed fill.
Google is faked by test_retusz's ``nb3`` fixture, which records each body."""
from __future__ import annotations

import io

import pytest
from PIL import Image

from test_retusz import (  # noqa: F401 — fixtures
    _box_mask, _decode, _half_white, _png, _role, _studio_importable, client, nb3,
)

BED = (100, 100, 300, 250)          # the bed on a 400×300 packshot
WOOD, NEW = (200, 190, 180), (10, 60, 200)


def _post(client, step, files=None, **data):
    files = {k: (f"{k}.png", v, "image/png") for k, v in {"image": _png(), **(files or {})}.items() if v}
    return client.post(f"/api/meli-scene/{step}", data={"api_key": "k", **data}, files=files)


def _saved(nb3, body) -> Image.Image:
    return Image.open(nb3["tmp"] / body["image_ref"]).convert("RGB")


def test_page_is_served(client):
    assert client.get("/meli-scene").status_code == 200


def test_mask_then_background_by_mask_ref(client, nb3):
    nb3["reply"] = lambda body: _half_white(1024, 768)
    r = _post(client, "mask").json()
    assert r["success"] and 0.4 < r["coverage"] < 0.6
    prompt = nb3["bodies"][0]["input"][0]["text"]
    assert "wooden bed" in prompt and "upholster" not in prompt

    nb3["reply"] = Image.new("RGB", (1024, 768), NEW)
    out = _post(client, "background", {"background": _png(color=(1, 2, 3))}, mask_ref=r["mask_ref"])
    image = _saved(nb3, out.json())
    assert image.getpixel((380, 150)) == WOOD and image.getpixel((20, 150)) == NEW


def test_background_edits_all_but_the_bed_and_keeps_its_pixels(client, nb3):
    nb3["reply"] = Image.new("RGB", (1024, 768), NEW)
    r = _post(client, "background", {"mask": _box_mask(400, 300, BED), "background": _png(color=(1, 2, 3))})
    body = r.json()
    assert body["success"] and body["warning"] == "" and (body["width"], body["height"]) == (400, 300)
    image = _saved(nb3, body)
    assert image.getpixel((200, 175)) == WOOD
    assert image.getpixel((20, 20)) == NEW
    _text, base, mask, setting = nb3["bodies"][0]["input"]
    assert (_role(base), _role(mask), _role(setting)) == ("base_image", "mask", None)
    sent = _decode(mask).convert("L")
    assert sent.size == _decode(base).size
    assert sent.getpixel((sent.width // 2, sent.height // 2)) == 0 and sent.getpixel((5, 5)) == 255


def test_reframed_answer_is_flagged(client, nb3):
    nb3["reply"] = Image.new("RGB", (1024, 1024), NEW)
    r = _post(client, "background", {"mask": _box_mask(400, 300, BED), "background": _png()})
    assert "proporcje" in r.json()["warning"]


def test_fill_runs_on_the_background_render_inside_a_box_around_the_bed(client, nb3):
    Image.new("RGB", (400, 300), (0, 200, 0)).save(nb3["tmp"] / "scene.png")
    nb3["reply"] = Image.new("RGB", (1024, 768), NEW)
    r = _post(client, "fill", {"image": None, "mask": _box_mask(400, 300, BED), "plush_image": _png()},
              items="plush,mattress", image_ref="scene.png")
    image = _saved(nb3, r.json())
    assert image.getpixel((200, 175)) == NEW          # inside the bed
    assert image.getpixel((200, 85)) == NEW           # room for toys above the frame
    assert image.getpixel((20, 20)) == (0, 200, 0)    # the new background stays
    content = nb3["bodies"][0]["input"]
    prompt = content[0]["text"]
    assert len(content) == 4 and "mattress that fits" in prompt
    assert "sitting naturally on the bed. Use the real product from image 3" in prompt
    assert "exactly the toys image 3 shows" in prompt and "a few" not in prompt
    assert "Do not add any bedding" in prompt


def test_fill_takes_look_and_arrangement_from_separate_photos(client, nb3):
    nb3["reply"] = Image.new("RGB", (1024, 768), NEW)
    toy, styled, bedding = (250, 0, 0), (0, 250, 0), (0, 0, 250)
    r = _post(client, "fill", {
        "mask": _box_mask(400, 300, BED), "plush_image": _png(color=toy),
        "plush_layout": _png(color=styled), "bedding_layout": _png(color=bedding),
    }, items="bedding,plush")
    assert r.json()["success"]
    content = nb3["bodies"][0]["input"]
    near = lambda i, c: all(abs(a - b) < 8 for a, b in zip(_decode(content[i]).convert("RGB").getpixel((5, 5)), c))
    # content[0] is the prompt, so content[n] is "image n".
    assert len(content) == 6 and near(3, bedding) and near(4, toy) and near(5, styled)
    lines = content[0]["text"].splitlines()
    bed_line = next(x for x in lines if x.startswith("- bedding."))
    toy_line = next(x for x in lines if x.startswith("- plush toys"))
    assert "as image 3 shows" in bed_line and "look of the bedding from it as well" in bed_line and "same number" in bed_line
    assert "real product from image 4" in toy_line and "as image 5 shows" in toy_line
    assert "Take only the arrangement" in toy_line
    # The number of toys follows the product photo, not the styled bed.
    assert "exactly the toys image 4 shows, once each" in toy_line and "same number" not in toy_line and "a few" not in toy_line


def test_photo_of_an_item_that_is_not_chosen_is_not_sent(client, nb3):
    nb3["reply"] = Image.new("RGB", (1024, 768), NEW)
    _post(client, "fill", {"mask": _box_mask(400, 300, BED), "plush_layout": _png()}, items="mattress")
    assert len(nb3["bodies"][0]["input"]) == 3


def test_rotated_phone_photo_is_read_upright():
    from studio.meli_scene import _decode as decode

    exif = Image.Exif()
    exif[0x0112] = 6
    buf = io.BytesIO()
    Image.new("RGB", (40, 20)).save(buf, format="JPEG", exif=exif)
    assert decode(buf.getvalue(), 100).size == (20, 40)


@pytest.mark.parametrize("step,files,data,code", [
    ("mask", {}, {"api_key": ""}, "MISSING_API_KEY"),
    ("mask", {"image": None}, {}, "MISSING_BASE_IMAGE"),
    ("background", {}, {}, "MISSING_BACKGROUND"),
    ("background", {"background": _png()}, {}, "MISSING_MASK"),
    ("background", {"background": _png()}, {"mask_ref": "../../etc/x_mask.png"}, "BAD_MASK"),
    ("background", {"background": _png(), "mask": _png(color=(0, 0, 0))}, {}, "EMPTY_MASK"),
    ("background", {"background": _png(), "mask": _png(color=(255, 255, 255))}, {}, "FULL_MASK"),
    ("fill", {"mask": _box_mask(400, 300, BED)}, {"items": "sofa"}, "MISSING_ITEMS"),
    ("fill", {"image": None}, {"items": "plush", "image_ref": "../secret.png"}, "BAD_IMAGE_REF"),
])
def test_bad_input_never_reaches_google(client, nb3, step, files, data, code):
    r = _post(client, step, files, **data)
    assert r.status_code == 400 and r.json()["error_code"] == code
    assert nb3["bodies"] == []


def test_billing_error_keeps_its_code(client, nb3):
    nb3.update(status=402, reply={"error": {"code": 402, "message": "prepayment credits depleted"}})
    r = _post(client, "mask")
    assert r.status_code == 402 and r.json()["error_code"] == "BILLING_REQUIRED"
