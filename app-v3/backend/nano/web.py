"""Start the web app: ``python -m nano.web``."""

from __future__ import annotations

import os

import uvicorn

from nano.as_user import drop_root
from nano.migrate import migrate
from nano.settings import get_settings


def main() -> None:
    drop_root()
    migrate()
    uvicorn.run(
        "nano.api.app:create_app",
        factory=True,
        host=os.environ.get("HOST", "0.0.0.0"),
        port=int(os.environ.get("PORT", "8000")),
        log_level=get_settings().log_level.lower(),
        access_log=False,
    )


if __name__ == "__main__":
    main()
