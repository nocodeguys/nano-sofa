"""Writes frontend/openapi.json, from which the pages get their types.

python scripts/openapi.py          update it (then: cd frontend && npm run types)
python scripts/openapi.py --check  fail when it is out of date
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from fastapi.openapi.utils import get_openapi  # noqa: E402

from nano.api.app import create_app  # noqa: E402

TARGET = ROOT / "frontend" / "openapi.json"


def main() -> int:
    app = create_app()
    for route in app.routes:  # short names for the generated types: "create_job"
        if hasattr(route, "operation_id") and getattr(route, "include_in_schema", False):
            route.operation_id = route.name
    text = (
        json.dumps(get_openapi(title="Nano Sofa", version="1", routes=app.routes), indent=1, ensure_ascii=False) + "\n"
    )
    if "--check" in sys.argv:
        if not TARGET.is_file() or TARGET.read_text(encoding="utf-8") != text:
            print("frontend/openapi.json is out of date: run `npm run types` in app-v3/frontend")
            return 1
        return 0
    TARGET.parent.mkdir(exist_ok=True)
    TARGET.write_text(text, encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
