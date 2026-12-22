"""Rules of the catalogue: what may be published, and which field a mistake is in."""

from __future__ import annotations

import copy

import pytest

NEW = {
    "id": "wool",
    "name_pl": "Wełna",
    "prop_pl": "tkana",
    "finish_pl": "matowy",
    "tex": "weave",
    "noun_en": "herringbone wool upholstery fabric",
    "texture_en": "A heavy herringbone wool weave.",
}


@pytest.fixture
def bundled(environment):
    from nano.engine import snapshot

    payload, files = snapshot.bundled()
    return copy.deepcopy(payload), files


def problems(payload, files, before=None, level="error"):
    from nano.catalogue_check import check

    return {p.path: p.message for p in check(payload, files, before).problems if p.level == level}


@pytest.mark.parametrize(
    ("area", "index", "change", "path", "words"),
    [
        ("materials", 1, {"noun_en": " "}, "materials/1/noun_en", "nie może być puste"),
        ("materials", 1, {"texture_en": ""}, "materials/1/texture_en", "nie może być puste"),
        ("materials", 1, {"id": "Bouclé!"}, "materials/1/id", "małe litery"),
        ("materials", 1, {"id": "knit-left"}, "materials/1/id", "-left"),  # would be read as a photo of "knit"
        ("materials", 1, {"id": "knit"}, "materials/1/id", "Powtórzone ID"),
        ("colors", 0, {"hex": "ivory"}, "colors/0/hex", "#RRGGBB"),
        ("colors", 0, {"id": "velutto-27"}, "collections/0/codes/3/code", "już jest"),
        ("collections", 0, {"material": "silk"}, "collections/0/material", "silk"),
        ("backdrops", 1, {"id": "scandi"}, "scenes/0/id", "Powtórzone ID"),
        ("backdrops", 1, {"plate": "../../etc/passwd"}, "backdrops/1/plate", "brakuje pliku"),
        ("backdrops", 0, {"locks": {"tod": "noc", "shadow": "soft_diffuse"}}, "backdrops/0/locks/tod", "z listy"),
        ("backdrops", 0, {"normalize": {"bakground": [1, 2, 3]}}, "backdrops/0/normalize", "bakground"),
        ("backdrops", 0, {"normalize": {"background": [1, 2]}}, "backdrops/0/normalize/background", "wartość"),
    ],
)
def test_mistakes_point_to_the_field(bundled, area, index, change, path, words):
    payload, files = bundled
    payload["catalog"][area][index].update(change)
    assert words in problems(payload, files)[path]


@pytest.mark.parametrize(("area", "kept"), [("materials", "boucle"), ("colors", "greige"), ("backdrops", "ivory")])
def test_what_the_engine_falls_back_to_cannot_be_removed(bundled, area, kept):
    payload, files = bundled
    payload["catalog"][area] = [e for e in payload["catalog"][area] if e["id"] != kept]
    assert kept in problems(payload, files)[area]


def test_wood_colours_of_meli(bundled):
    payload, files = bundled
    payload["meli"]["colors"] = [
        {"id": "dab", "name_pl": "Dąb", "hex": "#C8A27A"},
        {"id": "dab-2", "name_pl": "Dąb ciemny", "opacity": 33},
    ]
    found = problems(payload, files)
    assert "myli się z kolejnym zdjęciem" in found["meli/1/id"]  # dab-2.jpg = second photo of "dab"
    assert found.keys() == {"meli/1/id", "meli/1/opacity", "meli/1/hex"}


def test_advice_is_given_only_about_what_changed(bundled):
    payload, files = bundled
    before = copy.deepcopy(payload)
    assert problems(payload, files, before, "warning") == {}
    payload["catalog"]["materials"] += [NEW, {**NEW, "id": "velvet2", "noun_en": "plush velvet"}]
    payload["catalog"]["backdrops"][0]["hex"] = "#123456"
    assert problems(payload, files) == {}
    warnings = problems(payload, files, before, "warning")
    assert warnings.keys() == {"materials/10/noun_en", "backdrops/0/prompt_en"}


def test_a_lost_picture_file_is_found(bundled):
    payload, files = bundled
    files["material-references/boucle.jpg"] = "0" * 64
    assert "wgraj zdjęcie ponownie" in problems(payload, files)["materials"]


def test_a_page_starts_only_with_a_model_it_has(bundled):
    payload, files = bundled
    payload["default_models"]["studio"] = "veo-1"
    found = problems(payload, files)
    assert list(found) == ["default_models/studio"] and "veo-1" in found["default_models/studio"]
