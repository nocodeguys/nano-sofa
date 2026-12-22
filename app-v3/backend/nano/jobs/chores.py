"""Work the worker does on its own, by the clock (cron lines are UTC)."""

from __future__ import annotations

from collections.abc import Callable

from nano.jobs import runner

EVERY: list[tuple[str, str, Callable[[], None]]] = [
    ("repair", "* * * * *", runner.repair),
]
