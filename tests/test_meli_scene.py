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


def _box_photo(w, h, box) -> bytes:
    """A wood-coloured bed on a dark blue packshot."""
    img = Image.new("RGB", (w, h), (0, 0, 60))
    img.paste(WOOD, box)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_page_is_served(client):
    assert client.get("/meli-scene").status_code == 200


ROOM = (120, 160, 220)


def _bright(image) -> tuple[float, float, float, float]:
    """The wood-coloured bed on a blue room: its box as shares of the frame."""
    red = image.split()[0].point(lambda v: 255 if v > 160 else 0).getbbox()
    return red[0] / image.width, red[1] / image.height, red[2] / image.width, red[3] / image.height


def _unchanged(body) -> Image.Image:
    """The model gives the picture back as it got it."""
    return _decode(body["input"][1]).convert("RGB")


def _background(client, nb3, bed=BED, packshot=None, size=(400, 300), reply=_unchanged, room=(600, 300), **data):
    nb3["reply"] = reply
    return _post(client, "background", {
        "image": packshot or _box_photo(*size, bed), "mask": _box_mask(*size, bed),
        "background": _png(*room, color=ROOM)}, **data)


def test_mask_then_background_by_mask_ref(client, nb3):
    nb3["reply"] = lambda body: _half_white(1024, 768)
    r = _post(client, "mask").json()
    assert r["success"] and 0.4 < r["coverage"] < 0.6
    prompt = nb3["bodies"][0]["input"][0]["text"]
    assert "wooden bed" in prompt and "upholster" not in prompt

    nb3["reply"] = _unchanged
    out = _post(client, "background", {"background": _png(color=ROOM)}, mask_ref=r["mask_ref"]).json()
    assert out["success"] and out["mask_ref"] != r["mask_ref"]


def test_room_and_bed_keep_their_pixels_whatever_the_model_paints(client, nb3):
    """The bug this guards: the model painted longer legs and its own room."""
    def repaint(body):
        image = _unchanged(body)
        w, h = image.size
        x0, _y0, _x1, y1 = _bright(image)
        # A leg stretched to the bottom, and a lighter patch of wall.
        image.paste(WOOD, (round(x0 * w), round(y1 * h), round((x0 + .05) * w), h))
        image.paste((250, 250, 250), (0, 0, w // 6, h // 6))
        return image

    body = _background(client, nb3, reply=repaint, place="0.4,0.5,0.8").json()
    image = _saved(nb3, body)
    assert _bright(image) == pytest.approx((.3, .2, .7, .8), abs=.012)
    w, h = image.size
    for x, y in ((.05, .05), (.32, .9), (.95, .5)):
        assert image.getpixel((int(x * w), int(y * h))) == pytest.approx(ROOM, abs=2)
    assert image.getpixel((w // 2, h // 2)) == pytest.approx(WOOD, abs=2)
    text, base, mask = nb3["bodies"][0]["input"]
    assert (_role(base), _role(mask)) == ("base_image", "mask")
    assert "do not lengthen them" in text["text"]
    sent = _decode(mask).convert("L")
    assert sent.size == _decode(base).size
    assert sent.getpixel((sent.width // 2, sent.height // 2)) == 0 and sent.getpixel((5, 5)) == 255


def test_shadows_of_the_answer_are_kept_and_never_fall_on_the_bed(client, nb3):
    def shade(body):
        image = _unchanged(body)
        w, h = image.size
        dark = image.point(lambda v: v * 6 // 10)
        image.paste(dark.crop((w // 4, h // 2, 3 * w // 4, int(.9 * h))), (w // 4, h // 2))
        return image

    body = _background(client, nb3, reply=shade, place="0.4,0.5,0.8").json()
    assert body["warning"] == ""
    image = _saved(nb3, body)
    w, h = image.size
    under = image.getpixel((w // 2, int(.83 * h)))
    assert under == pytest.approx(tuple(v * .6 for v in ROOM), abs=6)
    assert image.getpixel((w // 2, int(.7 * h))) == pytest.approx(WOOD, abs=2)
    assert image.getpixel((w // 20, h // 20)) == pytest.approx(ROOM, abs=2)


def test_answer_without_shadows_is_flagged(client, nb3):
    assert "nie dodał cieni" in _background(client, nb3, place="0.4,0.5,0.8").json()["warning"]


def test_different_packshots_end_up_at_the_same_place_and_scale(client, nb3):
    """Two framings of a 4:3 bed and a taller one → one width, centre and floor
    line, the room's proportions, and no bed stretched."""
    shots = [((400, 300), (100, 100, 300, 250)), ((600, 400), (20, 40, 420, 340)), ((400, 400), (150, 60, 350, 360))]
    for size, bed in shots:
        body = _background(client, nb3, bed, size=size, place="0.3,0.4,0.9").json()
        image = _saved(nb3, body)
        assert body["width"] / body["height"] == pytest.approx(2, abs=.02)
        x0, y0, x1, y1 = _bright(image)
        assert (x0, x1, y1) == pytest.approx((.25, .55, .9), abs=.012)
        shape = (x1 - x0) * image.width / ((y1 - y0) * image.height)
        assert shape == pytest.approx((bed[2] - bed[0]) / (bed[3] - bed[1]), rel=.04)
        # The fill step works on the moved bed.
        moved = Image.open(nb3["tmp"] / body["mask_ref"])
        assert moved.getpixel((int(.4 * moved.width), int(.85 * moved.height))) == 255


def test_packshots_of_one_size_give_files_of_one_size(client, nb3):
    """Beds at 50 % and 45 % of their frames, both placed at 50 %."""
    sizes = [_saved(nb3, _background(client, nb3, bed, room=(400, 300), place="0.5,0.5,0.9").json()).size
             for bed in (BED, (110, 100, 290, 250))]
    assert sizes == [(400, 300), (400, 300)]


def test_without_a_place_the_bed_stays_where_the_packshot_has_it(client, nb3):
    image = _saved(nb3, _background(client, nb3, room=(400, 300)).json())
    assert image.size == (400, 300)
    assert _bright(image) == pytest.approx((.25, 1 / 3, .75, 250 / 300), abs=.01)


def test_bed_that_would_leave_the_frame_is_shrunk_to_fit():
    from studio.bed_placement import Place, bed_box, place_bed

    tall = Image.new("L", (300, 600), 0)
    tall.paste(255, (30, 30, 270, 570))
    canvas, mask, cut = place_bed(Image.new("RGB", (300, 600), WOOD), tall, Image.new("RGB", (800, 400), ROOM),
                                  Place(.8, .5, .9))
    x0, y0, x1, y1 = bed_box(mask)
    assert y0 >= .01 and y1 == pytest.approx(.9, abs=.02) and not cut
    assert (x0 + x1) / 2 == pytest.approx(.5, abs=.02)
    assert canvas.size == mask.size and max(canvas.size) <= 600


def test_old_backdrop_does_not_frame_the_bed(client, nb3):
    """The packshot's black backdrop bleeds into the bed's rim."""
    packshot = Image.new("RGB", (400, 300), (0, 0, 0))
    packshot.paste((100, 95, 90), BED)
    packshot.paste(WOOD, (BED[0] + 1, BED[1] + 1, BED[2] - 1, BED[3] - 1))
    buf = io.BytesIO()
    packshot.save(buf, format="PNG")
    image = _saved(nb3, _background(client, nb3, packshot=buf.getvalue(), room=(400, 300)).json())
    row = [image.getpixel((x, 175)) for x in range(90, 115)]
    assert min(p[0] for p in row) >= ROOM[0] - 3 and min(p[1] for p in row) >= ROOM[1] - 3


def test_bed_touching_the_packshot_edge_is_flagged(client, nb3):
    r = _background(client, nb3, (0, 100, 300, 250), place="0.4,0.5,0.8")
    assert "dotyka krawędzi" in r.json()["warning"]


@pytest.mark.parametrize("place", ["x", "0.5,0.5", "0,0.5,0.9", "0.5,0.5,1.2", "nan,0.5,0.9"])
def test_bad_place_is_refused(client, nb3, place):
    r = _background(client, nb3, place=place)
    assert r.status_code == 400 and r.json()["error_code"] == "BAD_PLACE" and nb3["bodies"] == []


@pytest.mark.parametrize("size,tier,edge", [("1K", "1K", 1200), ("2K", "2K", 1800), ("", "2K", 1800)])
def test_size_sets_the_tier_and_the_file_in_every_step(client, nb3, size, tier, edge):
    shot, bed = _box_photo(1800, 1350, (450, 450, 1350, 1125)), (450, 450, 1350, 1125)
    nb3["reply"] = lambda body: Image.open(io.BytesIO(_box_mask(1800, 1350, bed))).convert("RGB")
    mask = _post(client, "mask", {"image": shot}, size=size).json()
    nb3["reply"] = _unchanged
    scene = _post(client, "background", {"image": shot, "background": _png(2000, 1500, color=ROOM)},
                  mask_ref=mask["mask_ref"], place="0.5,0.5,0.9", size=size).json()
    fill = _post(client, "fill", {"image": None}, items="mattress", size=size,
                 image_ref=scene["image_ref"], mask_ref=scene["mask_ref"]).json()
    assert [(r["width"], r["height"]) for r in (scene, fill)] == [(edge, edge * 3 // 4)] * 2
    assert [b["response_format"]["image_size"] for b in nb3["bodies"]] == [tier] * 3
    assert all(max(_decode(b["input"][1]).size) == edge for b in nb3["bodies"])
    assert len({r["cost"] for r in (mask, scene, fill)}) == 1


def test_smaller_fill_of_a_large_background(client, nb3):
    """The size was changed between the steps."""
    Image.new("RGB", (1800, 1350), ROOM).save(nb3["tmp"] / "scene.png")
    nb3["reply"] = _unchanged
    r = _post(client, "fill", {"image": None, "mask": _box_mask(1800, 1350, (450, 450, 1350, 1125))},
              items="mattress", image_ref="scene.png", size="1K").json()
    assert (r["width"], r["height"]) == (1200, 900)


def test_renders_are_not_saved_with_the_slow_png_search(client, nb3, monkeypatch):
    """optimize=True added 6-11 s to every photo."""
    saved = []
    save = Image.Image.save
    monkeypatch.setattr(Image.Image, "save", lambda self, fp, format=None, **kw: (
        saved.append((str(fp), kw)), save(self, fp, format, **kw))[1])
    body = _background(client, nb3, place="0.4,0.5,0.8").json()
    master = [kw for name, kw in saved if name.endswith(body["image_ref"])]
    assert master and not any(kw.get("optimize") for kw in master)


def test_reframed_answer_is_flagged(client, nb3):
    nb3["reply"] = Image.new("RGB", (1024, 1024), NEW)
    r = _post(client, "fill", {"mask": _box_mask(400, 300, BED)}, items="mattress")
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


def test_fill_takes_everything_from_one_photo(client, nb3):
    nb3["reply"] = Image.new("RGB", (1024, 768), NEW)
    r = _post(client, "fill", {
        "mask": _box_mask(400, 300, BED), "set_image": _png(color=(250, 0, 0)), "plush_image": _png(),
    }, items="mattress,bedding,plush")
    assert r.json()["success"]
    content = nb3["bodies"][0]["input"]
    # The one photo replaces the photos of single items.
    assert len(content) == 4 and _decode(content[3]).convert("RGB").getpixel((5, 5))[0] > 240
    prompt = content[0]["text"]
    assert "the real mattress, bedding, plush toys from it" in prompt and "Image 3 is one photograph" in prompt
    assert "no bedding or no plush toys, do not invent" in prompt and "a few plush" not in prompt
    assert "Do not add any" not in prompt


def test_only_the_chosen_things_are_taken_from_the_one_photo(client, nb3):
    nb3["reply"] = Image.new("RGB", (1024, 768), NEW)
    _post(client, "fill", {"mask": _box_mask(400, 300, BED), "set_image": _png()}, items="bedding")
    prompt = nb3["bodies"][0]["input"][0]["text"]
    assert "the real bedding from it" in prompt and "mattress may be hidden" not in prompt
    assert "Do not add any mattress or toys the base photograph does not already show, even if another" in prompt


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
