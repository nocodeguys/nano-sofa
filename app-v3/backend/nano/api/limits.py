"""What one visitor may take from the server: size of a request, requests at the same time."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, MutableMapping
from typing import Annotated, Any
from weakref import WeakKeyDictionary

from fastapi import Depends, HTTPException
from starlette.requests import cookie_parser
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from nano.security import COOKIE_NAME
from nano.settings import get_settings

_MB = 1024 * 1024
_ORDER_LIMIT = 8 * _MB  # 200 photos with all their fields are far below
_STRANGER_LIMIT = 64 * 1024  # an e-mail and a password
_AT_ONCE = 10  # requests that use the database; each takes up to two of its 20 connections

_turns: MutableMapping[asyncio.AbstractEventLoop, asyncio.Semaphore] = WeakKeyDictionary()


async def _wait_for_turn() -> AsyncIterator[None]:
    """A page with 200 photos asks for all their previews at once. Those that wait here take no
    thread and no connection, so everybody else still gets an answer."""
    async with _turns.setdefault(asyncio.get_running_loop(), asyncio.Semaphore(_AT_ONCE)):
        yield


Turn = Annotated[None, Depends(_wait_for_turn, scope="function")]


def _limit(scope: Scope) -> tuple[int, str]:
    """Bytes, and what to say above that."""
    headers = {k.lower(): v.decode("latin-1") for k, v in scope["headers"]}
    if COOKIE_NAME not in cookie_parser(headers.get(b"cookie", "")):
        return _STRANGER_LIMIT, "Zaloguj się ponownie."
    if headers.get(b"content-type", "").startswith("multipart/"):
        megabytes = get_settings().max_upload_mb
        return (megabytes + 1) * _MB, f"Plik jest za duży — limit to {megabytes} MB."
    return _ORDER_LIMIT, "Za dużo danych w jednym zleceniu."


class RequestLimits:
    """Stops a request that is too big before it fills the memory or the disk."""

    def __init__(self, app: ASGIApp) -> None:
        self._app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            return await self._app(scope, receive, send)
        (limit, text), received = _limit(scope), 0
        too_big: dict[str, Any] = {"error": text, "error_code": "FILE_TOO_BIG"}
        length = dict(scope["headers"]).get(b"content-length", b"0")
        if "\0" in scope["path"]:
            missing = {"error": "Nie ma takiego adresu.", "error_code": "NOT_FOUND"}
            return await JSONResponse(missing, 404)(scope, receive, send)
        if not length.isdigit() or int(length) > limit:
            return await JSONResponse(too_big, 413)(scope, receive, send)

        async def counted() -> Message:  # a request may lie about its length, or not tell it
            nonlocal received
            message = await receive()
            received += len(message.get("body", b""))
            if received > limit:
                raise HTTPException(413, too_big)
            return message

        await self._app(scope, counted, send)
