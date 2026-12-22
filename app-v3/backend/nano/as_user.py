"""In the image every command starts as root and at once becomes the user ``nano``.

Coolify creates the shared folder as root, and its Terminal opens as root too.
So each command first hands the folder over and then gives up its rights for
good. Outside the image (no ``APP_USER``) nothing happens.
"""

from __future__ import annotations

import logging
import os
import pwd
from pathlib import Path

from nano.settings import get_settings

log = logging.getLogger("nano.as_user")


def drop_root() -> None:
    name = os.environ.get("APP_USER", "")
    if not name or os.geteuid() != 0:
        return
    user = pwd.getpwnam(name)
    settings = get_settings()
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    _give(settings.data_dir, user.pw_uid, user.pw_gid)
    # Only our own folders: a copy of the old photos beside them stays as it is.
    for folder in (
        settings.outputs_dir,
        settings.uploads_dir,
        settings.thumbs_dir,
        settings.catalogue_dir,
        settings.engine_dir,
    ):
        if folder.is_dir():
            _give_all(folder, user.pw_uid, user.pw_gid)
    os.initgroups(name, user.pw_gid)
    os.setgid(user.pw_gid)
    os.setuid(user.pw_uid)
    os.environ["HOME"] = user.pw_dir


def _give(path: Path | str, uid: int, gid: int) -> None:
    try:
        if os.lstat(path).st_uid != uid:
            os.lchown(path, uid, gid)
    except FileNotFoundError:
        pass  # the other container removed it in this moment
    except OSError as exc:
        log.warning("cannot change the owner of %s: %s", path, exc)


def _give_all(folder: Path, uid: int, gid: int) -> None:
    _give(folder, uid, gid)
    for root, folders, files in os.walk(folder):
        for name in (*folders, *files):
            _give(os.path.join(root, name), uid, gid)
