"""May this catalogue be used? Rules, each with the field it is about.

``check`` also tidies what it accepts (spaces, HEX in capitals, default names of
colour codes), so the published version is always the clean one.

Why some rules exist: an entry the engine cannot read breaks the renders of
everybody, and a fabric whose English name says something else than its texture
text gives the wrong fabric (../../ARCHITECTURE.md, invariant 1).
"""

from __future__ import annotations

import copy
import re
import unicodedata
from dataclasses import dataclass, field
from functools import lru_cache
from typing import Any, Literal

from pydantic import BaseModel

from nano import catalogue_backdrops, catalogue_pictures
from nano.catalogue_shape import PAGES
from nano.engine import snapshot
from nano.engine.adapter import get_engine

ID = re.compile(r"^[a-z][a-z0-9_-]{1,47}$")
MELI_ID = re.compile(r"^[a-z0-9][a-z0-9-]{0,47}$")
CODE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$")
HEX = re.compile(r"^#[0-9A-F]{6}$")
# The engine falls back to these when an order names nothing or something unknown.
KEEP = {"materials": "boucle", "colors": "greige", "backdrops": "ivory"}
ID_HINT = "ID może mieć małe litery (bez polskich znaków), cyfry, _ i -, od 2 do 48 znaków, i zaczyna się literą"


class Problem(BaseModel):
    """``path`` leads to the field: ``materials/2/texture_en``. A warning does not stop publishing."""

    path: str
    where: str
    message: str
    level: Literal["error", "warning"] = "error"


@dataclass
class Checked:
    payload: dict[str, Any]
    files: dict[str, str]
    problems: list[Problem] = field(default_factory=list)

    @property
    def errors(self) -> list[Problem]:
        return [p for p in self.problems if p.level == "error"]


class Fields:
    """The fields of one entry: tidies them and notes what is wrong."""

    def __init__(self, entry: dict[str, Any], path: str, where: str, problems: list[Problem]) -> None:
        self.entry, self.path, self.where, self.problems = entry, path, where, problems

    def problem(self, key: str, message: str, level: Literal["error", "warning"] = "error") -> None:
        self.problems.append(Problem(path=f"{self.path}/{key}", where=self.where, message=message, level=level))

    def text(self, key: str, label: str, limit: int, *, required: bool = True) -> str:
        value = str(self.entry.get(key) or "").strip()
        if key in self.entry or required:
            self.entry[key] = value
        if required and not value:
            self.problem(key, f"{label}: pole nie może być puste")
        elif len(value) > limit:
            self.problem(key, f"{label}: maksymalnie {limit} znaków")
        return value

    def hex(self, *, required: bool = True) -> str:
        value = str(self.entry.get("hex") or "").strip().upper()
        if value and not value.startswith("#"):
            value = f"#{value}"
        if "hex" in self.entry or required:
            self.entry["hex"] = value
        if (required or value) and not HEX.fullmatch(value):
            self.problem("hex", "HEX: kolor musi mieć format #RRGGBB")
        return value

    def id(self, seen: set[str], *, pattern: re.Pattern[str] = ID, hint: str = ID_HINT) -> str:
        value = str(self.entry.get("id") or "").strip()
        self.entry["id"] = value
        if not pattern.fullmatch(value):
            self.problem("id", hint)
        elif value == "custom":
            self.problem("id", "ID „custom” jest zajęte przez aplikację")
        elif value in seen:
            self.problem("id", f"Powtórzone ID: {value}")
        seen.add(value)
        return value


def check(payload: dict[str, Any], files: dict[str, str], before: dict[str, Any] | None = None) -> Checked:
    """``before`` = the published payload: advice is given only about what is new or changed."""
    get_engine()  # makes the engine's own tables importable
    result = Checked(copy.deepcopy(payload), dict(files))
    catalog, meli = result.payload["catalog"], result.payload["meli"]
    problems = result.problems
    _limits(catalog, problems)
    material_ids = _materials(catalog["materials"], problems)
    group_ids = _colours(catalog["colors"], problems)
    _collections(catalog.get("collections") or [], material_ids, group_ids, problems)
    _backgrounds(catalog, files, problems)
    _meli(meli["colors"], files, problems)
    _models(result.payload["default_models"], problems)
    _pictures(files, problems)
    _advice(catalog, (before or {}).get("catalog") or {}, problems)
    result.files = catalogue_pictures.used_files(result.payload, files)
    return result


def check_engine(checked: Checked) -> None:
    """Last guard before renders depend on it: let the engine read the whole catalogue."""
    if checked.errors:
        return
    try:
        get_engine().prepare(snapshot.load(checked.payload, checked.files))
    except Exception as exc:
        message = f"Silnik zdjęć nie potrafi odczytać tego katalogu ({type(exc).__name__}: {exc})"
        checked.problems.append(Problem(path="", where="Katalog", message=message))


def _limits(catalog: dict[str, Any], problems: list[Problem]) -> None:
    names = {"materials": ("tkanin", 50), "colors": ("kolorów", 100), "collections": ("kolekcji", 50)}
    for key, (name, most) in {**names, "backdrops": ("teł", 50), "scenes": ("scen", 50)}.items():
        if len(catalog.get(key) or []) > most:
            problems.append(Problem(path=key, where="Katalog", message=f"Za dużo {name} — limit to {most}"))
    kept = {"materials": "tkanina", "colors": "kolor bazowy", "backdrops": "tło"}
    for key, name in kept.items():
        if KEEP[key] not in {entry.get("id") for entry in catalog[key]}:
            message = f"Musi zostać {name} „{KEEP[key]}”: silnik używa go, gdy zlecenie nie podaje innego"
            problems.append(Problem(path=key, where="Katalog", message=message))


def _materials(entries: list[dict[str, Any]], problems: list[Problem]) -> set[str]:
    seen: set[str] = set()
    for index, entry in enumerate(entries):
        where = f"Tkanina {entry.get('name_pl') or index + 1}"
        fields = Fields(entry, f"materials/{index}", where, problems)
        if fields.id(seen).endswith(catalogue_pictures.VIEW_ENDINGS):
            fields.problem("id", "ID nie może kończyć się na -left, -right, -behavior ani -application")
        fields.text("name_pl", "Nazwa", 120)
        fields.text("prop_pl", "Krótki opis", 240)
        fields.text("finish_pl", "Wykończenie", 80)
        fields.text("tex", "Typ podglądu", 48)
        fields.text("noun_en", "Nazwa dla modelu", 240)
        fields.text("texture_en", "Opis faktury", 8000)
        entry["avoid_en"] = [v.strip() for v in entry.get("avoid_en") or [] if v.strip()]
    return seen


def _colours(entries: list[dict[str, Any]], problems: list[Problem]) -> set[str]:
    seen: set[str] = set()
    for index, entry in enumerate(entries):
        fields = Fields(entry, f"colors/{index}", f"Kolor {entry.get('name_pl') or index + 1}", problems)
        fields.id(seen)
        fields.text("name_pl", "Nazwa", 120)
        fields.text("prompt_en", "Opis dla modelu", 2000)
        fields.hex()
        entry["fabric"] = entry.get("fabric") is not False
    return seen


def _collections(entries: list[dict[str, Any]], materials: set[str], groups: set[str], problems: list[Problem]) -> None:
    seen: set[str] = set()
    colour_ids = set(groups)  # a code is a colour too: "<collection>-<code>"
    for index, entry in enumerate(entries):
        where = f"Kolekcja {entry.get('name_pl') or index + 1}"
        fields = Fields(entry, f"collections/{index}", where, problems)
        fields.id(seen)
        name = fields.text("name_pl", "Nazwa", 120)
        fields.text("description_pl", "Opis", 1000, required=False)
        if entry.get("material") not in materials:
            fields.problem("material", f"Tkaniny „{entry.get('material')}” nie ma w katalogu")
        codes = entry.get("codes") or []
        if len(codes) > 200:
            fields.problem("codes", "Za dużo kodów — limit to 200")
        seen_codes: set[str] = set()
        for number, code in enumerate(codes):
            at = f"collections/{index}/codes/{number}"
            _code(Fields(code, at, f"{where}, kod {code.get('code') or number + 1}", problems), name, seen_codes)
            code["group"] = code.get("group") if code.get("group") in groups else ""
            colour_id = code.get("id") or f"{entry['id']}-{code['code']}"
            if colour_id in colour_ids:
                fields.problem(f"codes/{number}/code", f"Kolor o ID „{colour_id}” już jest w katalogu")
            colour_ids.add(colour_id)


def _code(fields: Fields, collection: str, seen: set[str]) -> None:
    entry = fields.entry
    code = str(entry.get("code") or "").strip()
    entry["code"] = code
    if not CODE.fullmatch(code):
        fields.problem("code", "Kod: litery, cyfry, kropka, _ i -, do 32 znaków")
    elif code.lower() in seen:
        fields.problem("code", f"Powtórzony kod {code}")
    seen.add(code.lower())
    value = fields.hex()
    entry["name_pl"] = fields.text("name_pl", "Nazwa", 120, required=False) or f"{collection} {code}"
    entry["prompt_en"] = (
        fields.text("prompt_en", "Opis dla modelu", 2000, required=False)
        or f"{entry['name_pl']} — exact upholstery colour hex {value}"
    )
    entry["hex_verified"] = entry.get("hex_verified") is not False
    if entry.get("id") is not None and not ID.fullmatch(str(entry["id"])):
        fields.problem("code", "Nieprawidłowe ID koloru")


def _backgrounds(catalog: dict[str, Any], files: dict[str, str], problems: list[Problem]) -> None:
    seen: set[str] = set()  # backdrops, their old names and scenes share one list of ids
    for index, entry in enumerate(catalog["backdrops"]):
        fields = Fields(entry, f"backdrops/{index}", f"Tło {entry.get('name_pl') or index + 1}", problems)
        fields.id(seen)
        fields.text("name_pl", "Nazwa", 120)
        fields.text("prompt_en", "Opis dla modelu", 8000)
        fields.hex(required=not entry.get("transparent"))
        for alias in entry.get("aliases") or []:
            if alias in seen:
                fields.problem("aliases", f"Nazwa „{alias}” jest już zajęta")
            seen.add(alias)
        _picture_exists(fields, "plate", "Plansza", files)
        catalogue_backdrops.check_profile(fields)
    for index, entry in enumerate(catalog.get("scenes") or []):
        fields = Fields(entry, f"scenes/{index}", f"Scena {entry.get('name_pl') or index + 1}", problems)
        fields.id(seen)
        fields.text("name_pl", "Nazwa", 120)
        fields.text("prompt_en", "Opis dla modelu", 8000)
        _picture_exists(fields, "photo", "Zdjęcie", files)


def _picture_exists(fields: Fields, key: str, label: str, files: dict[str, str]) -> None:
    name = fields.entry.get(key)
    if name and f"{catalogue_pictures.SCENE_FOLDER}/{name}" not in files:
        fields.problem(key, f"{label}: brakuje pliku {name}")


def _meli(entries: list[dict[str, Any]], files: dict[str, str], problems: list[Problem]) -> None:
    from studio.meli import OPACITY_LEVELS

    seen: set[str] = set()
    for index, entry in enumerate(entries):
        fields = Fields(entry, f"meli/{index}", f"Meli {entry.get('name_pl') or index + 1}", problems)
        hint = "ID może mieć małe litery (bez polskich znaków), cyfry i -, do 48 znaków"
        meli_id = fields.id(seen, pattern=MELI_ID, hint=hint)
        fields.text("name_pl", "Nazwa", 120)
        value = fields.hex(required=False)
        text = fields.text("prompt_en", "Opis dla modelu", 2000, required=False)
        fields.text("group", "Grupa", 80, required=False)
        if entry.get("opacity") is not None and entry["opacity"] not in OPACITY_LEVELS:
            fields.problem("opacity", "Krycie: wybierz jeden z poziomów z listy")
        if not value and not text and not catalogue_pictures.meli_files(meli_id, files):
            message = "Sam opis nazwą to za mało: podaj HEX, opis dla modelu albo dodaj zdjęcie wzornika"
            fields.problem("hex", message)
    for index, entry in enumerate(entries):  # "dab-2.jpg" is the second photo of "dab"
        base, _, number = entry["id"].rpartition("-")
        if number.isdigit() and base in seen:
            message = f"ID „{entry['id']}” myli się z kolejnym zdjęciem koloru „{base}” — wybierz inne"
            problems.append(Problem(path=f"meli/{index}/id", where=f"Meli {entry['name_pl']}", message=message))


@lru_cache(maxsize=1)
def page_models() -> dict[str, list[str]]:
    """Which models a page offers. Asked from the engine, as the pages do."""
    engine, snap = get_engine(), snapshot.current()
    config = engine.read("config", {}, snap).data
    lists = {
        "studio": config["models"],
        "editorial": config["editorial_models"],
        "lab": config["lab_models"],
        "retusz": engine.read("retusz/config", {}, snap).data["models"],
        "meli": engine.read("meli/config", {}, snap).data["models"],
    }
    return {page: [m["id"] for m in models if not m.get("deprecated")] for page, models in lists.items()}


def _models(defaults: dict[str, str], problems: list[Problem]) -> None:
    offered = page_models()
    for page, name in PAGES.items():
        if defaults.get(page) not in offered[page]:
            message = f"Model „{defaults.get(page) or 'brak'}” nie jest dostępny na tej stronie — wybierz inny"
            problems.append(Problem(path=f"default_models/{page}", where=f"Model strony {name}", message=message))


def _pictures(files: dict[str, str], problems: list[Problem]) -> None:
    for name, digest in files.items():
        if not snapshot.blob_path(digest).is_file():
            message = f"Na serwerze nie ma pliku {name} — wgraj zdjęcie ponownie"
            problems.append(Problem(path=catalogue_pictures.path_of(name), where="Zdjęcia", message=message))


# Words that say nothing about the kind of fabric.
_PLAIN = frozenset(
    ["fabric", "upholstery", "textile", "material", "with", "visible", "very", "soft", "fine", "natural"]
)


def _plain(text: str) -> str:
    return unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()


def noun_fits(noun: str, texture: str) -> bool:
    """Does the texture text talk about the fabric the short name promises?"""
    words = set(re.findall(r"[a-z]{4,}", _plain(noun))) - _PLAIN
    return not words or any(word[:5] in _plain(texture) for word in words)


def _advice(catalog: dict[str, Any], before: dict[str, Any], problems: list[Problem]) -> None:
    def changed(area: str, *keys: str) -> Any:
        old = {e["id"]: e for e in before.get(area) or []}
        for index, entry in enumerate(catalog[area]):
            known = old.get(entry["id"], {})
            if any(entry.get(k) != known.get(k) for k in keys):
                yield Fields(entry, f"{area}/{index}", str(entry["name_pl"] or entry["id"]), problems)

    for fields in changed("materials", "noun_en", "texture_en"):
        noun, texture = fields.entry["noun_en"], fields.entry["texture_en"]
        if noun and texture and not noun_fits(noun, texture):
            message = (
                "Opis faktury nie wspomina o tym, co mówi nazwa dla modelu. Model słucha najpierw nazwy, "
                "więc użyj w obu tych samych słów, np. „woven chenille” i „woven … chenille yarns”"
            )
            fields.problem("noun_en", message, "warning")
    for fields in changed("backdrops", "hex", "prompt_en"):
        value = fields.entry["hex"]
        if value and value not in fields.entry["prompt_en"].upper():
            message = f"Opis dla modelu nie podaje koloru {value} — wpisz go, żeby zdjęcia trafiały w ten odcień"
            fields.problem("prompt_en", message, "warning")
