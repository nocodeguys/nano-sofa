"""The web app: API + the built pages.

Every module in this folder with a ``router`` is added on its own and needs a
login. Only a ``public_router`` answers without one.
"""

from __future__ import annotations

import importlib
import logging
import pkgutil
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, Response

import nano.api as package
from nano.api.deps import current_user
from nano.api.limits import RequestLimits
from nano.api.schemas import ErrorOut
from nano.batches import BatchError
from nano.catalogue_shape import CatalogueError
from nano.settings import get_settings

log = logging.getLogger("nano.web")


@asynccontextmanager
async def _lifespan(_app: FastAPI) -> AsyncIterator[None]:
    from nano.engine.adapter import get_engine

    get_engine()  # loaded now, not during somebody's first click
    yield


def _error(status: int, message: str, code: str, **more: Any) -> JSONResponse:
    return JSONResponse({"error": message, "error_code": code, **more}, status_code=status)


def create_app() -> FastAPI:
    logging.basicConfig(level=get_settings().log_level)
    # Without a login nobody sees the list of routes either.
    app = FastAPI(title="Nano Sofa Studio", lifespan=_lifespan, docs_url=None, redoc_url=None, openapi_url=None)

    app.add_middleware(RequestLimits)

    @app.exception_handler(HTTPException)
    async def http_error(_request: Request, exc: HTTPException) -> Response:
        if isinstance(exc.detail, dict):
            return JSONResponse(exc.detail, status_code=exc.status_code)
        return _error(exc.status_code, str(exc.detail), "HTTP_ERROR")

    @app.exception_handler(BatchError)
    async def batch_error(_request: Request, exc: BatchError) -> Response:
        return _error(409, str(exc), "NOT_POSSIBLE")

    @app.exception_handler(CatalogueError)
    async def catalogue_error(_request: Request, exc: CatalogueError) -> Response:
        return _error(exc.status, str(exc), exc.code)

    @app.exception_handler(RequestValidationError)
    async def bad_request(_request: Request, exc: RequestValidationError) -> Response:
        detail = "; ".join(f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in exc.errors()[:5])
        return _error(422, "Nieprawidłowe dane.", "INVALID_REQUEST", detail_en=detail)

    @app.exception_handler(Exception)
    async def unexpected(request: Request, exc: Exception) -> Response:
        log.error("%s %s failed", request.method, request.url.path, exc_info=exc)
        return _error(500, "Błąd serwera. Spróbuj ponownie.", "SERVER_ERROR")

    errors: dict[int | str, dict[str, Any]] = {"4XX": {"model": ErrorOut}}
    for info in sorted(pkgutil.iter_modules(package.__path__), key=lambda m: m.name):
        module = importlib.import_module(f"nano.api.{info.name}")
        if hasattr(module, "public_router"):
            app.include_router(module.public_router, responses=errors)
        if hasattr(module, "router"):
            app.include_router(module.router, dependencies=[Depends(current_user)], responses=errors)

    _add_pages(app, get_settings().frontend_dir)
    return app


def _add_pages(app: FastAPI, folder: Path) -> None:
    """The single-page frontend: real files as they are, any other address → index.html."""

    @app.get("/{path:path}", include_in_schema=False)
    def page(path: str) -> Response:
        if path.startswith("api/"):
            return _error(404, "Nie ma takiego adresu.", "NOT_FOUND")
        root = folder.resolve()
        file = (root / path).resolve()
        if path and file.is_relative_to(root) and file.is_file():
            forever = path.startswith("assets/")  # these names contain a content hash
            cache = "public, max-age=31536000, immutable" if forever else "no-cache"
            return FileResponse(file, headers={"Cache-Control": cache})
        index = root / "index.html"
        if path.startswith("assets/") or not index.is_file():
            return _error(404, "Strona nie została zbudowana albo plik zniknął po aktualizacji.", "NOT_FOUND")
        return FileResponse(index, headers={"Cache-Control": "no-cache"})
