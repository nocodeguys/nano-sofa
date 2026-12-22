"""Own name, and for administrators the people who may log in. No e-mails are sent:
the administrator passes a new password on in person."""

from __future__ import annotations

import re
import secrets
from typing import Literal

import sqlalchemy as sa
from fastapi import APIRouter
from pydantic import BaseModel, Field

from nano import security
from nano.api.deps import AdminUser, CurrentUser, Db, problem
from nano.api.schemas import UserOut
from nano.models import User

router = APIRouter(prefix="/api", tags=["accounts"])
Role = Literal["admin", "user"]
_EMAIL = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")
# No letters or digits that look alike: people read these passwords aloud.
_SIGNS = "abcdefghjkmnpqrstuvwxyz23456789"


class NameIn(BaseModel):
    name: str = Field(max_length=120)


class NewUserIn(BaseModel):
    email: str = Field(max_length=200)
    name: str = Field("", max_length=120)
    role: Role = "user"


class UserPatch(BaseModel):
    name: str | None = Field(None, max_length=120)
    role: Role | None = None
    active: bool | None = None


class UserWithPassword(BaseModel):
    """The only time the password can be seen; the database keeps its hash."""

    user: UserOut
    password: str


def new_password() -> str:
    return "-".join("".join(secrets.choice(_SIGNS) for _ in range(4)) for _ in range(4))


@router.patch("/account")
def change_own_name(body: NameIn, user: CurrentUser) -> UserOut:
    user.name = body.name.strip()
    return UserOut.of(user)


@router.get("/users")
def list_users(admin: AdminUser, db: Db) -> list[UserOut]:
    return [UserOut.of(u) for u in db.scalars(sa.select(User).order_by(User.active.desc(), User.name, User.email))]


@router.post("/users", status_code=201)
def add_user(body: NewUserIn, admin: AdminUser, db: Db) -> UserWithPassword:
    email = body.email.strip().lower()
    if not _EMAIL.fullmatch(email):
        raise problem(400, "To nie wygląda na adres e-mail.", "BAD_EMAIL")
    if db.scalar(sa.select(User.id).where(User.email == email)):
        raise problem(409, "Osoba z tym adresem e-mail ma już konto.", "EMAIL_TAKEN")
    password = new_password()
    user = User(email=email, name=body.name.strip(), role=body.role, password_hash=security.hash_password(password))
    db.add(user)
    db.flush()
    return UserWithPassword(user=UserOut.of(user), password=password)


def _other(db: Db, admin: User, user_id: int) -> User:
    """Somebody else's account. All administrators are locked together, so two of
    them cannot switch each other off in the same moment."""
    db.execute(sa.select(User.id).where(User.role == "admin").order_by(User.id).with_for_update())
    user = db.scalar(sa.select(User).where(User.id == user_id).execution_options(populate_existing=True))
    if user is None:
        raise problem(404, "Nie ma takiej osoby.", "NOT_FOUND")
    return user


def _active_admins(db: Db) -> int:
    query = sa.select(sa.func.count()).select_from(User).where(User.role == "admin", User.active.is_(True))
    return db.scalar(query) or 0


@router.patch("/users/{user_id}")
def change_user(user_id: int, body: UserPatch, admin: AdminUser, db: Db) -> UserOut:
    user = _other(db, admin, user_id)
    if body.active is False and user.id == admin.id:
        raise problem(400, "Nie możesz wyłączyć własnego konta.", "OWN_ACCOUNT")
    if body.name is not None:
        user.name = body.name.strip()
    if body.role is not None:
        user.role = body.role
    if body.active is not None:
        user.active = body.active
    db.flush()
    if not _active_admins(db):
        raise problem(409, "To jedyny administrator. Najpierw nadaj tę rolę komuś innemu.", "LAST_ADMIN")
    if not user.active:
        security.close_all_sessions(db, user.id)
    return UserOut.of(user)


@router.post("/users/{user_id}/password")
def reset_password(user_id: int, admin: AdminUser, db: Db) -> UserWithPassword:
    """A new password for somebody who forgot theirs; ends their logins everywhere."""
    if user_id == admin.id:
        raise problem(400, "Własne hasło zmienisz w części „Moje konto”.", "OWN_ACCOUNT")
    user = _other(db, admin, user_id)
    password = new_password()
    user.password_hash = security.hash_password(password)
    security.close_all_sessions(db, user.id)
    return UserWithPassword(user=UserOut.of(user), password=password)
