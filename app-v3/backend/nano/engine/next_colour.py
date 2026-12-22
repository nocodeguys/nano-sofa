"""The finishing of a later colour of Warianty, as the old ``/api/generate-set`` did it.

Each later colour is a new photo of the product with the first picture as its
scene, so it gets the same fabric references as the first. What only the old
route did afterwards happens here: put the product in the same place and size on a
locked backdrop, and give the wall the same light.
"""

from __future__ import annotations

from collections.abc import Mapping
from pathlib import Path, PurePath
from typing import Any

from nano.settings import get_settings


def finish(data: dict[str, Any], fields: Mapping[str, str], first_picture: Path | None) -> None:
    """Corrects the finished picture in place and notes in ``data`` what was corrected."""
    from app.core.generator import TIGHT_SHOTS
    from studio import media, routes_generate
    from studio.catalog import background_treatment
    from studio.mappings import _CAM_PRESET_TO_STRUCTURED as OLD_CAMERAS

    treat = background_treatment(data.get("background"))
    shot = fields.get("shot") or OLD_CAMERAS.get(fields.get("cam", ""), ("hero",))[0]
    delivered = get_settings().outputs_dir / PurePath(str(data.get("image_url") or "-")).name
    master = delivered.with_suffix(".png")
    if first_picture is None or shot in TIGHT_SHOTS or treat["kind"] != "backdrop" or not master.is_file():
        return
    placed = lit = False
    if treat["locked"]:
        _, placed = routes_generate.match_anchor_geometry(master, first_picture)
    if not treat["transparent"]:
        _, lit = routes_generate.match_background_tone(master, first_picture)
    if (placed or lit) and delivered != master:
        quality = media._parse_quality(fields.get("output_quality", ""))
        media._derive_output(master, delivered.suffix.lstrip("."), quality, treat["transparent"])
    data.update(geometry_locked=placed, tone_locked=lit)
