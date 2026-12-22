"""Small, quick answers to "are you alive?". Docker asks every half a minute, so
nothing heavy may be imported here."""

from __future__ import annotations

import os
import urllib.request
from datetime import timedelta

from nano.models import AppState, now

WORKER_SILENT_AFTER = timedelta(seconds=90)


def worker_alive() -> bool:
    from nano.db import session_scope

    with session_scope() as session:
        state = session.get(AppState, "worker")
        return bool(state and state.updated_at > now() - WORKER_SILENT_AFTER)


def web_alive() -> bool:
    url = f"http://127.0.0.1:{os.environ.get('PORT') or 8000}/healthz"
    try:
        with urllib.request.urlopen(url, timeout=8) as answer:
            return bool(answer.status == 200)
    except OSError:
        return False
