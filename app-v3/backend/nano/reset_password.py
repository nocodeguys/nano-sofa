"""For the day when the only administrator forgot the password (server terminal):

python -m nano.reset_password name@example.com
"""

from __future__ import annotations

import sys

import sqlalchemy as sa

from nano import security
from nano.api.accounts import new_password
from nano.as_user import drop_root
from nano.db import session_scope
from nano.models import User


def main() -> None:
    drop_root()
    if len(sys.argv) != 2:
        sys.exit("Write the e-mail address: python -m nano.reset_password name@example.com")
    email = sys.argv[1].strip().lower()
    with session_scope() as session:
        user = session.scalar(sa.select(User).where(User.email == email))
        if user is None:
            known = session.scalars(sa.select(User.email).where(User.role == "admin").order_by(User.email))
            sys.exit(f"Nobody has the address {email}. Administrators: {', '.join(known) or 'none'}")
        password = new_password()
        user.password_hash = security.hash_password(password)
        user.active = True
        security.close_all_sessions(session, user.id)
    print(f"New password of {email}: {password}\nLog in and change it.")


if __name__ == "__main__":
    main()
