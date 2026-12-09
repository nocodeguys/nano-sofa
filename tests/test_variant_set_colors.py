"""/api/generate-set: own-HEX colours and colour isolation between variants.

Warianty accepts "#RRGGBB" entries next to catalogue ids in colors_csv. Each
variant renders in a fresh conversation: replaying the anchor's turn made the
model repaint every variant in the anchor's colour.
"""
from pathlib import Path

import pytest
from PIL import Image


@pytest.fixture()
def captured(server, monkeypatch, base_image):
    from app.core.generator import GenerationResult
    from studio import routes_generate

    reqs = []

    def fake_render(req, openai_key="", quality="", openrouter_key=""):
        reqs.append(req)
        out = Path(base_image).parent / f"set-{len(reqs)}.png"
        Image.new("RGB", (64, 48), (200, 190, 180)).save(out)
        return GenerationResult(
            success=True, generation_id=f"g{len(reqs)}", output_path=out,
            output_image=Image.open(out), next_history=["anchor-turn"],
            actual_cost=0.01, attempts=1, error_message=None,
            model_id=req.model_id, resolution="1K",
        )

    monkeypatch.setattr(routes_generate, "_render_product", fake_render)
    monkeypatch.setattr(routes_generate, "normalize_packshot", lambda path, profile: (path, False))
    return reqs


def _post(server, base_image, colors_csv, **fields):
    from fastapi.testclient import TestClient
    data = {"api_key": "AIza-test", "kind": "sofa", "mat": "boucle", "size": "3",
            "colors_csv": colors_csv, "background": "scandi", "shot": "hero"}
    data.update(fields)
    files = {"base_image": ("base.png", base_image.read_bytes(), "image/png")}
    return TestClient(server.app).post("/api/generate-set", data=data, files=files)


def test_custom_hex_renders_as_a_custom_colour_with_its_patch(server, base_image, captured):
    r = _post(server, base_image, "taupe,#a1b2c3,4d5e6f")
    assert r.status_code == 200, r.text
    body = r.json()
    assert [v["color"] for v in body["variants"]] == ["#A1B2C3", "#4D5E6F"]
    anchor, *variants = captured            # variants render in parallel: any order
    assert anchor.color_id == "taupe"
    assert sorted((v.color_id, v.upholstery_hex) for v in variants) == [
        ("custom", "#4D5E6F"), ("custom", "#A1B2C3")]
    assert all(v.upholstery_hex in v.upholstery_color for v in variants)


def test_hex_anchor_is_allowed(server, base_image, captured):
    r = _post(server, base_image, "#112233,cream")
    assert r.status_code == 200, r.text
    assert r.json()["anchor"]["color"] == "#112233"
    assert captured[0].upholstery_hex == "#112233"


@pytest.mark.parametrize("bad", ["#12345", "#GGGGGG", "#1234567"])
def test_malformed_hex_is_rejected(server, base_image, captured, bad):
    r = _post(server, base_image, f"taupe,{bad}")
    assert r.status_code >= 400
    assert "BAD_COLOR_HEX" in r.text
    assert captured == []


def test_variants_do_not_replay_the_anchor_conversation(server, base_image, captured):
    r = _post(server, base_image, "taupe,cream,graphite")
    assert r.status_code == 200, r.text
    _anchor, *variants = captured
    assert variants and all(v.prior_history == [] for v in variants)
    assert all(v.upholstery_hex != captured[0].upholstery_hex for v in variants)
