"""Makes a folder like the ``outputs`` of the old app, with the real old engine.

Runs in its own process (DATA_DIR = where to write, FAKE_AI=1) and prints, as
JSON, which file came from which page. Used by ``test_import.py``.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

STUDIO = {"color": "greige", "mat": "boucle", "background": "ivory", "res": "1K"}
# page of the old app → (action, form fields, name of the photo field)
ORDERS: dict[str, tuple[str, dict[str, str], str]] = {
    "studio": ("studio.generate", {**STUDIO, "product_name": "Sofa Luna"}, "base_image"),
    "lab": ("studio.generate", {**STUDIO, "model": "openai/gpt-image-2.5-flare", "product_name": "Lab"}, "base_image"),
    "editorial": ("free.generate", {"prompt": "A calm room with a sofa", "model": "gemini-nano-banana-2.1"}, ""),
    "editorial-other": ("free.generate", {"prompt": "A sofa by a window", "model": "openai/gpt-image-2.5-flare"}, ""),
    "video": ("video.generate", {"prompt": "slow push in", "model": "veo-3.1-fast-generate-preview"}, "image"),
    "meli": ("meli.recolor", {"color": "", "custom_name": "Dąb", "custom_hex": "#b08850", "res": "1K"}, "base"),
    "meli-google": (
        "meli.recolor",
        {"custom_name": "Dąb", "custom_hex": "#b08850", "res": "1K", "model": "gemini-nano-banana-2.1"},
        "base",
    ),
    "retusz-mask": ("retusz.mask", {}, "image"),
    "retusz": ("retusz.upscale", {"size": "2K"}, "image"),
    "meli-scene": ("scene.mask", {}, "image"),
}


def main() -> None:
    from conftest import bed_photo
    from nano.engine import snapshot
    from nano.engine.adapter import SendFile, get_engine
    from nano.settings import get_settings

    folder = get_settings().data_dir
    folder.mkdir(parents=True, exist_ok=True)
    photo = folder / "photo.jpg"
    photo.write_bytes(bed_photo())
    snap = snapshot.load(*snapshot.bundled())
    made = {}
    for page, (action, fields, field) in ORDERS.items():
        files = [SendFile(field, photo, "photo.jpg", "image/jpeg")] if field else []
        answer = get_engine().run(action, fields, files, snap)
        if not answer.ok:
            sys.exit(f"{page}: {answer.data}")
        made[page] = answer.data
    files = [SendFile(name, photo, "photo.jpg", "image/jpeg") for name in ("image", "background")]
    answer = get_engine().run("scene.background", {"mask_ref": made["meli-scene"]["mask_ref"]}, files, snap)
    if not answer.ok:
        sys.exit(f"meli-scene: {answer.data}")
    made["scene-mask"], made["meli-scene"] = made["meli-scene"], answer.data
    print(json.dumps(made))


if __name__ == "__main__":
    main()
