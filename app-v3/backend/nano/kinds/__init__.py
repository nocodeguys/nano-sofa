"""What a finished render starts next, for the kinds of batch where that matters.

A module here that names its ``KINDS`` and has ``after_step(session, batch, step)``
is found by itself; any other module is only a helper. The call happens in the
transaction that stores the finished step, with the batch row locked.
"""

from __future__ import annotations

import importlib
import pkgutil
from collections.abc import Callable
from functools import lru_cache

from sqlalchemy.orm import Session

from nano.models import Batch, Step

Planner = Callable[[Session, Batch, Step], None]


@lru_cache
def _planners() -> dict[str, Planner]:
    found: dict[str, Planner] = {}
    for info in pkgutil.iter_modules(__path__):
        module = importlib.import_module(f"{__name__}.{info.name}")
        planner = getattr(module, "after_step", None)
        if planner:
            found.update(dict.fromkeys(getattr(module, "KINDS", ()), planner))
    return found


def after_step(session: Session, batch: Batch, step: Step) -> None:
    planner = _planners().get(batch.kind)
    if planner:
        planner(session, batch, step)
