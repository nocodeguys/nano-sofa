"""The published catalogue as a ZIP with the layout of ``app-v2/``.

Unpacked over that folder it refreshes the starting files of the repository; an
unchanged entry gives an unchanged line, so the difference is easy to read.
"""

from __future__ import annotations

import io
import json
import zipfile
from typing import Any

from nano.engine import snapshot
from nano.models import CatalogueVersion


def _key_order(examples: list[Any]) -> list[str]:
    """Keys in the order the repository writes them (the database does not keep it)."""
    order: list[str] = []
    for example in examples:
        place = 0
        for key in example:
            if key in order:
                place = order.index(key) + 1
            else:
                order.insert(place, key)
                place += 1
    return order


def like(examples: list[Any], value: Any) -> Any:
    """``value`` with its keys in the order used by ``examples``."""
    if isinstance(value, list):
        inner = [e for example in examples if isinstance(example, list) for e in example]
        return [like(inner, v) for v in value]
    if not isinstance(value, dict):
        return value
    known = [e for e in examples if isinstance(e, dict)]
    if "id" in value:  # the same entry first: its order wins over that of its neighbours
        known.sort(key=lambda e: e.get("id") != value["id"])
    order = _key_order(known)
    keys = [k for k in order if k in value] + sorted(k for k in value if k not in order)
    return {k: like([e[k] for e in known if k in e], value[k]) for k in keys}


def _text(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


def as_zip(version: CatalogueVersion) -> bytes:
    def ours(name: str) -> Any:
        return json.loads((snapshot.OLD_APP / name).read_text(encoding="utf-8"))

    models = ours("models.json")
    models["defaults"] = like([models["defaults"]], version.payload["default_models"])
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("catalog.json", _text(like([ours("catalog.json")], version.payload["catalog"])))
        archive.writestr("meli/palette.json", _text(like([ours("meli/palette.json")], version.payload["meli"])))
        archive.writestr("models.json", _text(models))
        for name, digest in sorted(version.files.items()):
            folder, _, file = name.partition("/")
            place = snapshot.PICTURE_FOLDERS[folder].relative_to(snapshot.OLD_APP)
            archive.write(snapshot.blob_path(digest), f"{place}/{file}", zipfile.ZIP_STORED)
    return buffer.getvalue()
