"""What routes share: the database session, the logged-in user, clean errors."""

from __future__ import annotations

from collections.abc import Iterator
from typing import Annotated

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from nano.api.limits import Turn
from nano.db import session_scope
from nano.models import User
from nano.security import COOKIE_NAME, user_for_token


def get_session(_turn: Turn) -> Iterator[Session]:
    """One transaction per request."""
    with session_scope() as session:
        yield session


# scope="function": the transaction is committed before the answer is sent, so the
# next request of the same page already sees the change.
Db = Annotated[Session, Depends(get_session, scope="function")]


def problem(status: int, message: str, code: str = "BAD_REQUEST") -> HTTPException:
    """An error for the page: Polish text + a fixed code."""
    return HTTPException(status, detail={"error": message, "error_code": code})


def current_user(request: Request, db: Db) -> User:
    user = user_for_token(db, request.cookies.get(COOKIE_NAME, ""))
    if user is None:
        raise problem(401, "Zaloguj się ponownie.", "LOGIN_REQUIRED")
    return user


CurrentUser = Annotated[User, Depends(current_user)]


def admin_user(user: CurrentUser) -> User:
    if user.role != "admin":
        raise problem(403, "To może zrobić tylko administrator.", "ADMIN_ONLY")
    return user


AdminUser = Annotated[User, Depends(admin_user)]
