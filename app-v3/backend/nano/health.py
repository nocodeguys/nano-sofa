"""Small, quick answers to "are you alive?". Docker asks every half a minute, so
nothing heavy may be imported here."""

from __future__ import annotations

import os
import tempfile
import time
import urllib.request
from datetime import timedelta
from pathlib import Path

WORKER_SILENT_AFTER = timedelta(seconds=90)
_WORKER_NOTE = Path(tempfile.gettempdir()) / "nano-worker-alive"


def note_worker_alive() -> None:
    _WORKER_NOTE.touch()


def worker_alive() -> bool:
    """The worker of this very container. During a release two of them run, and the healthy
    old one must not speak for a new one that does not start."""
    try:
        return time.time() - _WORKER_NOTE.stat().st_mtime < WORKER_SILENT_AFTER.total_seconds()
    except OSError:
        return False


def web_alive() -> bool:
    url = f"http://127.0.0.1:{os.environ.get('PORT') or 8000}/healthz"
    try:
        with urllib.request.urlopen(url, timeout=8) as answer:
            return bool(answer.status == 200)
    except OSError:
        return False
