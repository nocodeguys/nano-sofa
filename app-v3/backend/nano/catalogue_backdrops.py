"""The "catalogue look" of a backdrop: fixed light, starting camera, tone correction.

The engine passes these values straight into its own tables, so one unknown word
or a misspelt key would stop every render. Hence the strict check.
"""

from __future__ import annotations

import dataclasses
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from nano.catalogue_check import Fields

LOCKS = {"tod": "Światło", "shadow": "Cień"}
CAMERA = {"shot": "Kadr", "lens": "Obiektyw", "dof": "Głębia ostrości", "height": "Wysokość kamery"}


def options() -> dict[str, set[str]]:
    from studio import mappings

    return {
        "tod": set(mappings._TOD_TO_PROMPT),
        "shadow": set(mappings._SHADOW_TO_PROMPT),
        "shot": set(mappings._SHOT_TYPE_TO_FRAMING),
        "lens": set(mappings._LENS_TO_PROMPT),
        "dof": set(mappings._DOF_TO_APERTURE),
        "height": set(mappings._HEIGHT_TO_PHRASE),
    }


def tone_fields() -> dict[str, Any]:
    """Every setting of the tone correction with its default (they tell the kind of value)."""
    from studio.normalize import PackshotProfile

    return {f.name: f.default for f in dataclasses.fields(PackshotProfile) if f.name not in ("name", "label")}


def _right_kind(key: str, value: Any, default: Any) -> bool:
    if key.endswith("_rgb") or key == "background":
        return isinstance(value, list) and len(value) == 3 and all(type(v) is int and 0 <= v <= 255 for v in value)
    if isinstance(default, bool):
        return isinstance(value, bool)
    if isinstance(default, int):
        return type(value) is int and 0 <= value <= 255
    return type(value) in (int, float) and -1 <= value <= 4


def check_profile(fields: Fields) -> None:
    allowed = options()
    for block, labels in (("locks", LOCKS), ("camera_defaults", CAMERA)):
        values = fields.entry.get(block) or {}
        for key, value in values.items():
            if key not in labels:
                fields.problem(block, f"Nieznane ustawienie „{key}”")
            elif value not in allowed[key]:
                fields.problem(f"{block}/{key}", f"{labels[key]}: wybierz wartość z listy")
    known = tone_fields()
    tones = fields.entry.get("normalize") or {}
    for key, value in tones.items():
        if key not in known:
            fields.problem("normalize", f"Nieznane ustawienie korekty „{key}”")
        elif not _right_kind(key, value, known[key]):
            fields.problem(f"normalize/{key}", "Nieprawidłowa wartość korekty tła")
