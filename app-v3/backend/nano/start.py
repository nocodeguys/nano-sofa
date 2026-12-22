"""What the Docker image runs. One image, two roles:

    APP_ROLE=web      the pages and the API (also when APP_ROLE is empty)
    APP_ROLE=worker   makes the photos, cleans up and copies files at night

``python -m nano.start --check`` answers Docker's health check for that role.
The messages are for the person who reads the log in Coolify.
"""

from __future__ import annotations

import os
import sys
import time

ROLES = ("web", "worker")
DATABASE_WAIT_S = 90


def role() -> str:
    return (os.environ.get("APP_ROLE") or "web").strip().lower()


def fail(message: str) -> None:
    print(f"\nCANNOT START: {message}\n", file=sys.stderr, flush=True)
    sys.exit(1)


def check_settings() -> None:
    from pydantic import ValidationError

    from nano.settings import get_settings

    if role() not in ROLES:
        fail(f"APP_ROLE is {role()!r}. Write web or worker.")
    try:
        settings = get_settings()
        _ = settings.sqlalchemy_url
    except ValidationError as exc:
        names = ", ".join(str(e["loc"][0]).upper() for e in exc.errors() if e["loc"])
        fail(f"these environment variables have a wrong value: {names}. {exc.errors()[0]['msg']}")
    except ValueError as exc:
        fail(str(exc))
    if os.environ.get("APP_USER") and not os.environ.get("DATABASE_URL"):
        fail("DATABASE_URL is empty. Paste the Internal URL of the PostgreSQL resource.")
    # Without a mounted folder every photo would vanish with the next deployment.
    if os.environ.get("APP_USER") and not os.path.ismount(settings.data_dir):
        fail(
            f"no folder of the server is mounted at {settings.data_dir}. In Coolify: Persistent Storage, "
            f"add a Directory Mount with the destination {settings.data_dir} (the same source for both apps)."
        )


def wait_for_database(seconds: float = DATABASE_WAIT_S) -> None:
    import sqlalchemy as sa

    from nano.db import get_engine

    end = time.monotonic() + seconds
    told = False
    while True:
        try:
            with get_engine().connect() as connection:
                connection.execute(sa.text("select 1"))
            return
        except sa.exc.OperationalError as exc:
            reason = str(exc.orig).strip().splitlines()[0] if exc.orig else str(exc)
            if time.monotonic() > end:
                fail(f"the database does not answer ({reason}). Is PostgreSQL running, and is DATABASE_URL right?")
            if not told:
                print(f"waiting for the database ({reason})", flush=True)
                told = True
            time.sleep(2)


def main() -> None:
    if "--check" in sys.argv:
        from nano import health

        sys.exit(0 if (health.worker_alive() if role() == "worker" else health.web_alive()) else 1)
    check_settings()
    wait_for_database()
    if role() == "worker":
        from nano import worker

        worker.main()
    else:
        from nano import web

        web.main()


if __name__ == "__main__":
    main()
