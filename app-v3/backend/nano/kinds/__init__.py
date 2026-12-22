"""What a finished render starts next, for the kinds of batch where that matters.

A module here that names its ``KINDS`` is found by itself; any other module is only
a helper. It may have ``after_step(session, batch, step)``, called when a render is
stored, and ``before_delete(session, batch, item)``, called when a person deletes one
photo. Both run in the caller's transaction with the batch row locked.
"""

from __future__ import annotations

import importlib
import pkgutil
from collections.abc import Callable
from functools import lru_cache
from typing import Any, Literal

from sqlalchemy.orm import Session

from nano.models import Batch, Item, Step

Hook = Literal["after_step", "before_delete"]


@lru_cache
def _hooks(name: Hook) -> dict[str, Callable[[Session, Batch, Any], None]]:
    found = {}
    for info in pkgutil.iter_modules(__path__):
        module = importlib.import_module(f"{__name__}.{info.name}")
        if hasattr(module, name):
            found.update(dict.fromkeys(getattr(module, "KINDS", ()), getattr(module, name)))
    return found


def after_step(session: Session, batch: Batch, step: Step) -> None:
    hook = _hooks("after_step").get(batch.kind)
    if hook:
        hook(session, batch, step)


def before_delete(session: Session, batch: Batch, item: Item) -> None:
    hook = _hooks("before_delete").get(batch.kind)
    if hook:
        hook(session, batch, item)
