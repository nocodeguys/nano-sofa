"""Runs the existing picture engine (``app/`` + ``app-v2/studio``) unchanged.

The old FastAPI routes are called inside this process, without a network. Before
the engine is imported, its catalogue tables and folders are replaced with
stand-ins (``nano.engine.proxies``), so each job sees its own catalogue version.
This module is the only place that knows how the old code is put together.
"""

from __future__ import annotations

import asyncio
import functools
import logging
import os
import sys
import threading
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx
from fastapi import FastAPI

from nano.engine import next_colour, snapshot
from nano.engine.actions import ACTIONS, KEY_FIELDS, MESSAGES, READ_PATHS
from nano.engine.proxies import PathProxy, TableProxy
from nano.settings import REPO_ROOT, get_settings
from nano.storage import make_folders

log = logging.getLogger("nano.engine")
logging.getLogger("httpx").setLevel("WARNING")  # it logs whole addresses, and one of them carries the Google key

_CATALOGUE_TABLES = (
    "CATALOG",
    "_COLOR_PL_TO_EN",
    "_COLOR_META",
    "_MATERIAL_PL_TO_EN",
    "_MATERIAL_TEXTURE_EN",
    "_MATERIAL_NEGATIVES_EN",
    "BACKDROPS",
    "SCENES",
    "_BACKGROUND_ALIASES",
)


@dataclass(frozen=True)
class SendFile:
    """A file for one form field. The same field may appear more than once."""

    field: str
    path: Path
    name: str = ""
    mime: str = "image/png"


@dataclass(frozen=True)
class Answer:
    status: int
    data: dict[str, Any]

    @property
    def ok(self) -> bool:
        return self.status < 400 and "error" not in self.data


class Engine:
    def __init__(self) -> None:
        make_folders()
        payload, files = snapshot.bundled()
        first = snapshot.load(payload, files)
        snapshot.set_default(first)
        self.app = _import_engine(self)
        self._loop = asyncio.new_event_loop()
        threading.Thread(target=self._loop.run_forever, name="engine", daemon=True).start()
        self._client = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=self.app, raise_app_exceptions=False),
            base_url="http://engine",
            timeout=None,
        )
        if get_settings().fake_ai:
            from nano.engine import fake

            fake.install()

    # -- catalogue ------------------------------------------------------------
    def prepare(self, snap: snapshot.Snapshot) -> snapshot.Snapshot:
        """Fill the prompt tables of a snapshot (once; they are derived data)."""
        if "PROFILES" not in snap.tables:
            _fill_tables(snap)
        return snap

    # -- calls ----------------------------------------------------------------
    def run(self, action: str, fields: dict[str, Any], files: list[SendFile], snap: snapshot.Snapshot) -> Answer:
        """One paid call. Blocking: the worker runs it in a job thread."""
        settings = get_settings()
        form = {k: str(v) for k, v in fields.items() if k not in KEY_FIELDS and v is not None}
        form["api_key"] = settings.gemini_api_key
        form["openrouter_key"] = settings.openrouter_api_key
        form["openai_key"] = settings.openai_api_key
        if settings.fake_ai:
            from nano.engine import fake

            form.update(api_key="fake", openrouter_key="fake", openai_key="fake")
            planned = fake.planned_failure(form, [f.name for f in files])
            if planned:
                return planned
        parts = [(f.field, (f.name or f.path.name, f.path.read_bytes(), f.mime)) for f in files]
        answer = self._send("POST", ACTIONS[action].path, snap, data=form, files=parts)
        if action == "studio.next-colour" and answer.ok:
            with snapshot.use(snap):
                next_colour.finish(answer.data, form, next((f.path for f in files if f.field == "scene_image"), None))
        code = str(answer.data.get("error_code") or "")
        if code in MESSAGES:
            answer.data["error"] = MESSAGES[code]
        return answer

    def read(self, path: str, params: dict[str, str], snap: snapshot.Snapshot) -> Answer:
        """A free, read-only engine route (model lists, prices, parameter texts)."""
        if path not in READ_PATHS:
            raise KeyError(path)
        if path == "video-models":
            params = {"api_key": "" if get_settings().fake_ai else get_settings().gemini_api_key}
        answer = self._send("GET", f"/api/{path}", snap, params=params)
        if path == "meli/config":  # the engine read this default once, while it was imported
            wanted = snap.payload["default_models"].get("meli")
            if any(m["id"] == wanted for m in answer.data.get("models", [])):
                answer.data["default_model"] = wanted
        return answer

    def _send(self, method: str, url: str, snap: snapshot.Snapshot, **kwargs: Any) -> Answer:
        self.prepare(snap)

        async def go() -> httpx.Response:
            with snapshot.use(snap):
                return await self._client.request(method, url, **kwargs)

        response = asyncio.run_coroutine_threadsafe(go(), self._loop).result()
        try:
            data = response.json()
        except ValueError:
            data = None
        if not isinstance(data, dict):
            log.error("engine answered %s to %s without JSON", response.status_code, url)
            data = {"error": "Błąd serwera podczas generowania. Ponów.", "error_code": "UNKNOWN", "retryable": True}
            return Answer(500, data)
        if "detail" in data and response.status_code == 422:  # a missing or wrong form field
            detail = str(data["detail"])[:500]
            data = {"error": "Nieprawidłowe dane zlecenia.", "error_code": "INVALID_REQUEST", "detail_en": detail}
        return Answer(response.status_code, data)


def _fill_tables(snap: snapshot.Snapshot) -> None:
    import studio.catalog as catalog
    import studio.mappings as mappings
    import studio.normalize as normalize

    raw = snap.payload["catalog"]
    flat = catalog.flatten_colors(raw)
    materials = raw.get("materials", [])
    backdrops, scenes, aliases = catalog._background_views(raw)
    snap.tables.update(
        CATALOG=raw,
        _COLOR_PL_TO_EN={c["id"]: c["prompt_en"] for c in flat},
        _COLOR_META={c["id"]: c for c in flat},
        _MATERIAL_PL_TO_EN={m["id"]: m["noun_en"] for m in materials},
        _MATERIAL_TEXTURE_EN={m["id"]: m["texture_en"] for m in materials},
        _MATERIAL_NEGATIVES_EN={m["id"]: list(m.get("avoid_en", [])) for m in materials},
        BACKDROPS=backdrops,
        SCENES=scenes,
        _BACKGROUND_ALIASES=aliases,
        DEFAULT_MODELS=snap.payload["default_models"],
    )
    with snapshot.use(snap):  # these two read the tables above
        snap.tables["_ENV_TO_SCENE"] = mappings._env_to_scene()
        snap.tables["PROFILES"] = normalize._profiles_from_catalog()


def _import_paths() -> Any:
    """``studio.paths`` refuses to load without the old, built frontend. The engine
    never serves it, so the check is answered with "yes" during this one import."""
    dist = snapshot.OLD_APP / "frontend" / "dist"
    real = Path.is_dir
    Path.is_dir = lambda self, **kw: self == dist or real(self, **kw)  # type: ignore[method-assign]
    try:
        import studio.paths as paths
    finally:
        Path.is_dir = real  # type: ignore[method-assign]
    return paths


def _one_at_a_time(function: Callable[..., Any], lock: threading.Lock) -> Callable[..., Any]:
    @functools.wraps(function)
    def wrapper(*args: Any, **kwargs: Any) -> Any:
        with lock:
            return function(*args, **kwargs)

    return wrapper


def _import_engine(engine: Engine) -> FastAPI:
    settings = get_settings()
    os.environ["OUTPUTS_DIR"] = str(settings.outputs_dir)
    # Clean-up belongs to nano.jobs.housekeeping; the old "keep the newest 800" must not run.
    os.environ["MAX_OUTPUT_FILES"] = os.environ["MAX_UPLOAD_FILES"] = str(10**9)
    for folder in (str(REPO_ROOT), str(snapshot.OLD_APP)):
        if folder not in sys.path:
            sys.path.insert(0, folder)

    paths = _import_paths()
    paths._MATERIAL_REFS_DIR = PathProxy(lambda s: s.folder / "material-references")
    paths._SCENE_REFS_DIR = PathProxy(lambda s: s.folder / "scene-references")

    import studio.catalog as catalog

    for table in _CATALOGUE_TABLES:
        setattr(catalog, table, TableProxy(table))
    default = snapshot.current()
    # mappings and normalize read these while they are being imported
    default.tables["CATALOG"] = default.payload["catalog"]
    views = catalog._background_views(default.payload["catalog"])
    default.tables.update(zip(("BACKDROPS", "SCENES", "_BACKGROUND_ALIASES"), views, strict=True))

    import studio.mappings as mappings
    import studio.normalize as normalize

    _fill_tables(default)
    mappings._ENV_TO_SCENE = TableProxy("_ENV_TO_SCENE")
    normalize.PROFILES = TableProxy("PROFILES")

    from app.core import cost_tracker, generator
    from app.core.model_registry import registry
    from studio import meli, meli_scene, retusz, routes_generate, routes_pages, routes_video

    meli._PALETTE_PATH = PathProxy(lambda s: s.folder / "palette.json")
    meli._REFS_DIR = PathProxy(lambda s: s.folder / "meli-references")
    registry.defaults = TableProxy("DEFAULT_MODELS")
    cost_tracker._DB_PATH = settings.engine_dir / "costs.db"
    if generator._OUTPUTS_DIR != paths._OUTPUT_DIR:
        raise RuntimeError("the engine does not write into the shared outputs folder")

    # One heavy correction at a time: each needs up to 1 GB of memory.
    lock = threading.Lock()
    for name in ("normalize_packshot", "match_anchor_geometry", "match_background_tone"):
        setattr(routes_generate, name, _one_at_a_time(getattr(routes_generate, name), lock))

    app = FastAPI(title="Nano Sofa engine (internal)", docs_url=None, openapi_url=None)
    for module in (routes_pages, routes_generate, routes_video, meli, meli_scene, retusz):
        app.include_router(module.router)
    return app


_engine: Engine | None = None
_engine_lock = threading.Lock()


def get_engine() -> Engine:
    """The one engine of this process (importing it takes a few seconds)."""
    global _engine
    with _engine_lock:
        if _engine is None:
            _engine = Engine()
    return _engine
