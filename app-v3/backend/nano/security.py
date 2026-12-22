"""Passwords, login sessions and the limit on wrong passwords."""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
from datetime import timedelta

import sqlalchemy as sa
from sqlalchemy.orm import Session

from nano.models import LoginAttempt, LoginSession, User, now
from nano.settings import get_settings

COOKIE_NAME = "nano_session"
MIN_PASSWORD = 10
_SCRYPT = {"n": 2**14, "r": 8, "p": 1}

# Wrong passwords allowed in this window: from one address, and from everyone together.
# Above the second one nobody can log in, so a few strangers must not reach it.
_WINDOW = timedelta(minutes=10)
_MAX_PER_ADDRESS = 10
_MAX_TOTAL = 1000


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, **_SCRYPT)
    return f"scrypt${base64.b64encode(salt).decode()}${base64.b64encode(digest).decode()}"


def check_password(password: str, stored: str) -> bool:
    try:
        scheme, salt, digest = stored.split("$")
        expected = base64.b64decode(digest)
        actual = hashlib.scrypt(password.encode(), salt=base64.b64decode(salt), **_SCRYPT)
    except ValueError:
        return False
    return scheme == "scrypt" and hmac.compare_digest(actual, expected)


# Checked when the e-mail is unknown, so both answers take the same time.
_DUMMY_HASH = hash_password(secrets.token_hex(16))


def too_many_attempts(session: Session, address: str) -> bool:
    since = now() - _WINDOW
    total, mine = session.execute(
        sa.select(sa.func.count(), sa.func.count().filter(LoginAttempt.address == address)).where(
            LoginAttempt.at > since
        )
    ).one()
    return bool(mine >= _MAX_PER_ADDRESS or total >= _MAX_TOTAL)


def find_user(session: Session, email: str, password: str) -> User | None:
    user = session.scalar(sa.select(User).where(User.email == email.strip().lower()))
    ok = check_password(password, user.password_hash if user else _DUMMY_HASH)
    return user if user and ok and user.active else None


def note_wrong_password(session: Session, address: str) -> None:
    session.add(LoginAttempt(address=address))
    session.execute(sa.delete(LoginAttempt).where(LoginAttempt.at < now() - timedelta(days=1)))


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def open_session(session: Session, user: User) -> str:
    """Returns the cookie value; the database keeps only its hash."""
    token = secrets.token_urlsafe(32)
    expires = now() + timedelta(days=get_settings().session_days)
    session.add(LoginSession(token_hash=_token_hash(token), user_id=user.id, expires_at=expires))
    session.execute(sa.delete(LoginSession).where(LoginSession.expires_at < now()))
    user.last_login_at = now()
    return token


def user_for_token(session: Session, token: str) -> User | None:
    if not token:
        return None
    row = session.get(LoginSession, _token_hash(token))
    if row is None or row.expires_at < now() or not row.user.active:
        return None
    days = timedelta(days=get_settings().session_days)
    if row.expires_at < now() + days - timedelta(days=1):  # used again → stays logged in
        row.expires_at = now() + days
    return row.user


def close_session(session: Session, token: str) -> None:
    session.execute(sa.delete(LoginSession).where(LoginSession.token_hash == _token_hash(token)))


def close_all_sessions(session: Session, user_id: int) -> None:
    session.execute(sa.delete(LoginSession).where(LoginSession.user_id == user_id))


def create_first_admin(session: Session) -> bool:
    """ADMIN_EMAIL + ADMIN_PASSWORD make the first account, only in an empty database."""
    settings = get_settings()
    if not settings.admin_email or not settings.admin_password:
        return False
    if session.scalar(sa.select(sa.func.count()).select_from(User)):
        return False
    session.add(
        User(
            email=settings.admin_email.strip().lower(),
            name="Administrator",
            password_hash=hash_password(settings.admin_password),
            role="admin",
        )
    )
    return True
