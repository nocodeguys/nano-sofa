"""Login, logout, own password."""

from __future__ import annotations

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel

from nano import security
from nano.api.deps import CurrentUser, Db, problem
from nano.api.schemas import UserOut
from nano.db import session_scope
from nano.settings import get_settings

# The only routes that answer without a login (see nano.api.app).
public_router = APIRouter(prefix="/api/auth", tags=["auth"])
router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginIn(BaseModel):
    email: str
    password: str


class PasswordIn(BaseModel):
    current: str
    new: str


def client_address(request: Request) -> str:
    """The visitor's address. Coolify's proxy appends it as the last entry."""
    forwarded = request.headers.get("x-forwarded-for", "")
    return (forwarded.split(",")[-1].strip() or (request.client.host if request.client else ""))[:64]


def set_cookie(request: Request, response: Response, token: str) -> None:
    secure = request.headers.get("x-forwarded-proto", request.url.scheme) == "https"
    response.set_cookie(
        security.COOKIE_NAME,
        token,
        max_age=get_settings().session_days * 86400,
        httponly=True,
        samesite="lax",
        secure=secure,
        path="/",
    )


@public_router.post("/login")
def login(body: LoginIn, request: Request, response: Response, db: Db) -> UserOut:
    address = client_address(request)
    if security.too_many_attempts(db, address):
        raise problem(429, "Za dużo prób logowania. Spróbuj ponownie za 10 minut.", "TOO_MANY_ATTEMPTS")
    user = security.find_user(db, body.email, body.password)
    if user is None:
        with session_scope() as own:  # must stay although this request is refused
            security.note_wrong_password(own, address)
        raise problem(401, "Nieprawidłowy e-mail lub hasło.", "WRONG_PASSWORD")
    set_cookie(request, response, security.open_session(db, user))
    return UserOut.of(user)


@public_router.post("/logout", status_code=204)
def logout(request: Request, response: Response, db: Db) -> None:
    security.close_session(db, request.cookies.get(security.COOKIE_NAME, ""))
    response.delete_cookie(security.COOKIE_NAME, path="/")


@router.get("/me")
def me(user: CurrentUser, request: Request, response: Response) -> UserOut:
    set_cookie(request, response, request.cookies[security.COOKIE_NAME])  # keeps the 30 days running
    return UserOut.of(user)


@router.post("/password")
def change_password(body: PasswordIn, user: CurrentUser, request: Request, response: Response, db: Db) -> UserOut:
    if not security.check_password(body.current, user.password_hash):
        raise problem(400, "Obecne hasło jest nieprawidłowe.", "WRONG_PASSWORD")
    if len(body.new) < security.MIN_PASSWORD:
        raise problem(400, f"Nowe hasło musi mieć co najmniej {security.MIN_PASSWORD} znaków.", "WEAK_PASSWORD")
    user.password_hash = security.hash_password(body.new)
    security.close_all_sessions(db, user.id)  # other devices must log in again
    set_cookie(request, response, security.open_session(db, user))
    return UserOut.of(user)
