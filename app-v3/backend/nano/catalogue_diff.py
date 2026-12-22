"""What differs between two catalogues, in words a person would use."""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any

from pydantic import BaseModel

from nano import catalogue_pictures
from nano.catalogue_shape import PAGES

_MATERIAL = {
    "name_pl": "zmieniona nazwa",
    "prop_pl": "zmieniony krótki opis",
    "finish_pl": "zmienione wykończenie",
    "tex": "zmieniony typ podglądu",
    "noun_en": "zmieniona nazwa dla modelu",
    "texture_en": "zmieniony opis faktury",
    "avoid_en": "zmieniona lista „czego unikać”",
}
_COLOUR = {
    "name_pl": "zmieniona nazwa",
    "hex": "zmieniony HEX",
    "prompt_en": "zmieniony opis dla modelu",
    "covers": "zmienione numery próbek",
    "group": "zmieniona grupa",
    "hex_verified": "zmienione oznaczenie HEX-a (zmierzony / przybliżony)",
    "opacity": "zmienione krycie",
    "finish": "zmienione wykończenie",
}
_COLLECTION = {
    "name_pl": "zmieniona nazwa",
    "material": "zmieniona tkanina",
    "description_pl": "zmieniony opis",
}
_BACKGROUND = {
    "name_pl": "zmieniona nazwa",
    "hex": "zmieniony HEX",
    "prompt_en": "zmieniony opis dla modelu",
    "prop_pl": "zmieniony krótki opis",
    "note_pl": "zmieniony krótki opis",
    "locks": "zmienione stałe światło",
    "camera_defaults": "zmieniona kamera na start",
    "normalize": "zmieniona korekta tła",
    "preview": "zmieniony podgląd",
    "transparent": "zmieniona przezroczystość",
}
# area: (a new entry, a removed entry, words for its fields)
_AREAS: dict[str, tuple[str, str, dict[str, str]]] = {
    "materials": ("nowa tkanina", "usunięta tkanina", _MATERIAL),
    "collections": ("nowa kolekcja", "usunięta kolekcja", _COLLECTION),
    "colors": ("nowy kolor", "usunięty kolor", _COLOUR),
    "backdrops": ("nowe tło", "usunięte tło", _BACKGROUND),
    "scenes": ("nowa scena", "usunięta scena", _BACKGROUND),
    "meli": ("nowy kolor Meli", "usunięty kolor Meli", _COLOUR),
}
_IGNORED = {"id", "codes", "plate", "photo"}  # ids pair the entries; the others are compared on their own


class Change(BaseModel):
    area: str  # tab of the admin page: materials, collections, colors, backdrops, scenes, meli, default_models
    id: str
    text: str
    before: str = ""
    after: str = ""


def _shown(value: Any) -> str:
    if value in (None, "", [], {}):
        return ""
    if isinstance(value, bool):
        return "tak" if value else "nie"
    if isinstance(value, list):
        return "\n".join(map(str, value))
    if isinstance(value, dict):
        return "\n".join(f"{k}: {v}" for k, v in sorted(value.items()))
    return str(value)


def _entries(payload: dict[str, Any], area: str) -> list[dict[str, Any]]:
    return payload["meli"]["colors"] if area == "meli" else payload["catalog"].get(area) or []


def _name(entry: dict[str, Any]) -> str:
    return str(entry.get("name_pl") or entry.get("id") or entry.get("code") or "bez nazwy")


def _fields(area: str, entry_id: str, name: str, old: Any, new: Any, words: dict[str, str]) -> Iterator[Change]:
    for key in dict.fromkeys([*words, *old, *new]):
        before, after = _shown(old.get(key)), _shown(new.get(key))
        if key not in _IGNORED and before != after:
            text = f"{name}: {words.get(key, f'zmienione pole „{key}”')}"
            yield Change(area=area, id=entry_id, text=text, before=before, after=after)


def _codes(old: dict[str, Any], new: dict[str, Any]) -> Iterator[Change]:
    before = {c["code"]: c for c in old.get("codes") or []}
    after = {c["code"]: c for c in new.get("codes") or []}
    for code, entry in after.items():
        if code not in before:
            yield Change(area="collections", id=new["id"], text=f"nowy kolor {_name(entry)} (kolekcja {_name(new)})")
        else:
            yield from _fields("collections", new["id"], _name(entry), before[code], entry, _COLOUR)
    for code, entry in before.items():
        if code not in after:
            text = f"usunięty kolor {_name(entry)} (kolekcja {_name(new)})"
            yield Change(area="collections", id=new["id"], text=text)


def _area(area: str, old: dict[str, Any], new: dict[str, Any]) -> Iterator[Change]:
    added, removed, words = _AREAS[area]
    before = {e["id"]: e for e in _entries(old, area)}
    after = {e["id"]: e for e in _entries(new, area)}
    for entry_id, entry in after.items():
        if entry_id not in before:
            count = f" (kolory: {len(entry['codes'])})" if entry.get("codes") else ""
            yield Change(area=area, id=entry_id, text=f"{added} {_name(entry)}{count}")
            continue
        yield from _fields(area, entry_id, _name(entry), before[entry_id], entry, words)
        yield from _codes(before[entry_id], entry)
    for entry_id, entry in before.items():
        if entry_id not in after:
            yield Change(area=area, id=entry_id, text=f"{removed} {_name(entry)}")
    kept = [i for i in before if i in after]
    if kept != [i for i in after if i in before]:
        yield Change(area=area, id="", text="zmieniona kolejność na liście")


def _role_name(area: str, role: str) -> str:
    if area == "materials":
        return catalogue_pictures.VIEW_NAMES[role]
    return {"backdrops": "plansza", "scenes": "podgląd"}.get(area, f"wzornik {role}")


def _picture_changes(old: Any, old_files: Any, new: Any, new_files: Any) -> Iterator[Change]:
    def by_owner(payload: dict[str, Any], files: dict[str, str]) -> dict[tuple[str, str, str], str]:
        return {who: digest for name, digest in files.items() if (who := catalogue_pictures.owner(name, payload))}

    before, after = by_owner(old, old_files), by_owner(new, new_files)
    names = {(area, e["id"]): (e, area) for area in _AREAS for e in _entries(new, area)}
    known = {(area, e["id"]) for area in _AREAS for e in _entries(old, area)}
    for who in sorted(before.keys() | after.keys()):
        area, entry_id, role = who
        if before.get(who) == after.get(who) or (area, entry_id) not in names or (area, entry_id) not in known:
            continue  # the same picture, or the whole entry is new or gone
        what = "nowe" if who not in before else "usunięte" if who not in after else "zamienione"
        text = f"{_name(names[area, entry_id][0])}: {what} zdjęcie — {_role_name(area, role)}"
        yield Change(area=area, id=entry_id, text=text)


def changes(old: dict[str, Any], old_files: dict[str, str], new: Any, new_files: dict[str, str]) -> list[Change]:
    result = [change for area in _AREAS for change in _area(area, old, new)]
    result += _picture_changes(old, old_files, new, new_files)
    for page, name in PAGES.items():
        before, after = old["default_models"].get(page, ""), new["default_models"].get(page, "")
        if before != after:
            text = f"{name}: zmieniony domyślny model"
            result.append(Change(area="default_models", id=page, text=text, before=before, after=after))
    return result
