"""Stand-ins for the engine's module-level tables and folders.

The old code reads names such as ``CATALOG`` or ``_MATERIAL_REFS_DIR`` directly.
These objects look the same but answer from the catalogue snapshot of the job
that is asking (``snapshot.current``).
"""

from __future__ import annotations

import os
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

from nano.engine import snapshot


class TableProxy(dict[str, Any]):
    """A read-only dict. Every method the engine, ``json`` and ``dict(...)`` use is
    forwarded; the C dict underneath stays empty."""

    def __init__(self, table: str) -> None:
        super().__init__()
        self._table = table

    def _data(self) -> dict[str, Any]:
        return snapshot.current().tables[self._table]

    def __getitem__(self, key: str) -> Any:
        return self._data()[key]

    def __contains__(self, key: object) -> bool:
        return key in self._data()

    def __iter__(self) -> Iterator[str]:
        return iter(self._data())

    def __len__(self) -> int:
        return len(self._data())

    def __bool__(self) -> bool:
        return bool(self._data())

    def __eq__(self, other: object) -> bool:
        return self._data() == other

    __hash__ = None

    def __repr__(self) -> str:
        return f"TableProxy({self._table}, {len(self)} entries)"

    def get(self, key: str, default: Any = None) -> Any:
        return self._data().get(key, default)

    def keys(self) -> Any:
        return self._data().keys()

    def values(self) -> Any:
        return self._data().values()

    def items(self) -> Any:
        return self._data().items()

    def copy(self) -> dict[str, Any]:
        return dict(self._data())

    def _refuse(self, *_args: Any, **_kwargs: Any) -> Any:
        raise TypeError("the catalogue is changed by publishing a new version, not in place")

    __setitem__ = __delitem__ = clear = update = pop = popitem = setdefault = _refuse


class PathProxy(os.PathLike[str]):
    """A folder or file inside the current snapshot."""

    def __init__(self, find: Callable[[snapshot.Snapshot], Path]) -> None:
        self._find = find

    def _path(self) -> Path:
        return self._find(snapshot.current())

    def __fspath__(self) -> str:
        return str(self._path())

    def __str__(self) -> str:
        return str(self._path())

    def __truediv__(self, other: str) -> Path:
        return self._path() / other

    def __getattr__(self, name: str) -> Any:
        return getattr(self._path(), name)
