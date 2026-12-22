"""One shared password in front of the whole site (SITE_PASSWORD).

Off while SITE_PASSWORD is empty, which is the default: a copy running on
someone's own computer opens as before. When it is set, every page, API call,
render and doc is refused without a session cookie. The gate is a middleware,
so a new route is closed unless it is added to _OPEN_PATHS here.

The cookie is ``<issued>.<signature>``, signed with a key derived from the
password. Nothing is stored on the server, sessions survive an image update,
and changing the password logs everyone out. ADMIN_TOKEN is separate and still
needed for /admin.
"""

from __future__ import annotations

import hashlib
import hmac
import html
import os
import re
import time
from collections import deque
from functools import lru_cache
from pathlib import Path
from urllib.parse import parse_qs, quote

from fastapi import APIRouter, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse, Response
from starlette.datastructures import MutableHeaders
from starlette.requests import HTTPConnection

from studio.paths import _DIST_DIR, logger

router = APIRouter(include_in_schema=False)

# /healthz stays open for the Docker health check and the install scripts.
_OPEN_PATHS = {"/healthz", "/login"}
_COOKIE = "nano_sofa_session"
_SESSION_S = 30 * 24 * 3600
# A cookie older than this is replaced on use, so only 30 days without a visit
# end a session, never a batch that is running.
_RENEW_AFTER_S = 24 * 3600
_MAX_FORM_BYTES = 8192

# Failed passwords in the last 10 minutes: per address, and in total because
# the address comes from a header that a caller can fake without a proxy.
_FAIL_WINDOW_S = 600
_FAIL_MAX_CLIENT = 10
_FAIL_MAX_TOTAL = 100
_failures: deque[tuple[float, str]] = deque()

# Paths on this site only: "//host" and "/\host" would leave it.
_NEXT_RE = re.compile(r"/(?:[\w.-][\w./-]*)?(?:\?[\w.,=&%+-]*)?", re.ASCII)

_TEMPLATE = (Path(__file__).with_name("login.html")).read_text(encoding="utf-8")
_LOGO = next((p.read_text(encoding="utf-8") for p in _DIST_DIR.glob("assets/logo-*.svg")), "nano sofa")


def _site_password() -> str:
    return os.environ.get("SITE_PASSWORD", "").strip()


def log_status() -> None:
    password = _site_password()
    if not password:
        logger.info("site login: off (SITE_PASSWORD is empty) — anyone who can reach this server can use it")
    elif len(password) < 12:
        logger.warning("site login: on, but SITE_PASSWORD is shorter than 12 characters")
    else:
        logger.info("site login: on")


@lru_cache(maxsize=4)
def _signing_key(password: str) -> bytes:
    # scrypt, so a leaked cookie is no shortcut to guessing the password.
    return hashlib.scrypt(password.encode(), salt=b"nano-sofa-session-v1", n=2**14, r=8, p=1, dklen=32)


def _sign(issued: str, password: str) -> str:
    return hmac.new(_signing_key(password), issued.encode(), hashlib.sha256).hexdigest()


def _session_age(conn: HTTPConnection, password: str) -> float | None:
    """Seconds since the session cookie was issued, None when it is not valid."""
    issued, _, signature = conn.cookies.get(_COOKIE, "").partition(".")
    if not re.fullmatch(r"[0-9]{1,12}", issued):
        return None
    if not hmac.compare_digest(signature.encode(), _sign(issued, password).encode()):
        return None
    age = time.time() - int(issued)
    return age if age < _SESSION_S else None


def _session_cookie(conn: HTTPConnection, password: str) -> str:
    issued = str(int(time.time()))
    # TLS ends at the proxy, so the app itself sees plain http.
    scheme = conn.headers.get("x-forwarded-proto", conn.url.scheme).split(",")[0].strip()
    return (
        f"{_COOKIE}={issued}.{_sign(issued, password)}; Path=/; Max-Age={_SESSION_S}; HttpOnly; SameSite=Lax"
        + ("; Secure" if scheme == "https" else "")
    )


def _safe_next(target: str) -> str:
    return target if _NEXT_RE.fullmatch(target) else "/"


def _login_page(target: str, error: str = "", status: int = 200) -> HTMLResponse:
    page = (
        _TEMPLATE.replace("{{logo}}", _LOGO)
        .replace("{{error}}", html.escape(error))
        .replace("{{next}}", html.escape(target))
    )
    return HTMLResponse(page, status_code=status, headers={"Cache-Control": "no-store"})


def _refusal(conn: HTTPConnection, method: str) -> Response:
    """A page visit goes to the form; everything else gets an error the pages can show."""
    if method in ("GET", "HEAD") and "text/html" in conn.headers.get("accept", ""):
        query = conn.url.query
        here = conn.url.path + (f"?{query}" if query else "")
        return RedirectResponse(f"/login?next={quote(here, safe='/')}", 303, headers={"Cache-Control": "no-store"})
    message = "Sesja wygasła. Zaloguj się w nowej karcie, a potem spróbuj tutaj ponownie."
    return JSONResponse(
        {"success": False, "error": message, "error_code": "LOGIN_REQUIRED", "retryable": False, "detail": message},
        status_code=401,
        headers={"Cache-Control": "no-store"},
    )


class SiteLoginMiddleware:
    """Plain ASGI, not BaseHTTPMiddleware, so streamed renders pass through untouched."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        password = _site_password()
        if not password or scope["type"] == "lifespan" or scope["path"] in _OPEN_PATHS:
            await self.app(scope, receive, send)
            return

        conn = HTTPConnection(scope)
        age = _session_age(conn, password)
        if age is None:
            if scope["type"] == "http":
                await _refusal(conn, scope["method"])(scope, receive, send)
            else:
                await send({"type": "websocket.close", "code": 1008})
            return

        async def send_renewed(message):
            if message["type"] == "http.response.start":
                MutableHeaders(scope=message).append("set-cookie", _session_cookie(conn, password))
            await send(message)

        await self.app(scope, receive, send_renewed if age > _RENEW_AFTER_S else send)


def _client_address(request: Request) -> str:
    # The last entry is the one our own proxy added.
    forwarded = request.headers.get("x-forwarded-for", "").rsplit(",", 1)[-1].strip()
    return forwarded or (request.client.host if request.client else "")


def _locked_out(client: str) -> bool:
    cutoff = time.monotonic() - _FAIL_WINDOW_S
    while _failures and _failures[0][0] < cutoff:
        _failures.popleft()
    return len(_failures) >= _FAIL_MAX_TOTAL or sum(c == client for _, c in _failures) >= _FAIL_MAX_CLIENT


@router.get("/login")
def login_form(request: Request, next: str = "/"):
    password = _site_password()
    target = _safe_next(next)
    if not password or _session_age(request, password) is not None:
        return RedirectResponse(target, 303)
    return _login_page(target)


@router.post("/login")
async def login(request: Request):
    password = _site_password()
    if not password:
        return RedirectResponse("/", 303)
    # Read by hand: this is the one form open to strangers, so its size is capped.
    body = b""
    async for chunk in request.stream():
        body += chunk
        if len(body) > _MAX_FORM_BYTES:
            return _login_page("/", "Nieprawidłowe hasło.", 413)
    form = parse_qs(body.decode("utf-8", "replace"))
    target = _safe_next(form.get("next", ["/"])[0])
    supplied = form.get("password", [""])[0].strip()

    client = _client_address(request)
    if _locked_out(client):
        return _login_page(target, "Za dużo nieudanych prób. Spróbuj ponownie za 10 minut.", 429)
    if not hmac.compare_digest(supplied.encode("utf-8", "replace"), password.encode()):
        _failures.append((time.monotonic(), client))
        logger.warning("site login: wrong password from %r", client[:64])
        return _login_page(target, "Nieprawidłowe hasło.", 401)

    response = RedirectResponse(target, 303)
    response.headers.append("set-cookie", _session_cookie(request, password))
    return response
