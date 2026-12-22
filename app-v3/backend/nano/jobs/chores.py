"""Work the worker does on its own, by the clock.

The cron lines are UTC. Poland is one hour ahead of UTC in winter and two in
summer, so 01:40 here is 2:40 or 3:40 there.
"""

from __future__ import annotations

from collections.abc import Callable

from nano import backup, cleanup
from nano.jobs import runner

EVERY: list[tuple[str, str, Callable[[], None]]] = [
    ("repair", "* * * * *", runner.repair),
    ("engine_temp", "25 * * * *", cleanup.remove_engine_temp),
    ("cleanup", "40 1 * * *", cleanup.nightly),
    ("backup", "20 2 * * *", backup.nightly),
]
