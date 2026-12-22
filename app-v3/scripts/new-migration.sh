#!/usr/bin/env bash
# Writes the database change that brings the tables up to nano/models.py:
#   scripts/new-migration.sh "photos have a colour"
# Then read the file it wrote: renames and data moves need a hand.
set -euo pipefail
cd "$(dirname "$0")/.."
[ $# = 1 ] || { sed -n 2,4p "$0"; exit 1; }
server=$(scripts/test-db.sh); python=${PYTHON:-python3}
DATA_DIR=$(mktemp -d); export DATA_DIR DATABASE_URL="${server%/*}/nano_new_migration"
sql() { "$python" -c 'import sys, psycopg; psycopg.connect(sys.argv[1], autocommit=True).execute(sys.argv[2])' "$server" "$1"; }
sql "drop database if exists nano_new_migration with (force)"; sql "create database nano_new_migration"
trap 'sql "drop database if exists nano_new_migration with (force)"; rm -rf "$DATA_DIR"' EXIT
cd backend
"$python" - "$1" <<'PY'
import sys
from pathlib import Path

from alembic import command

from nano.migrate import alembic_config

config = alembic_config()
command.upgrade(config, "head")
number = f"{len(list(Path('nano/migrations/versions').glob('0*.py'))) + 1:04d}"
command.revision(config, sys.argv[1], autogenerate=True, rev_id=number)
command.upgrade(config, "head")
command.check(config)
PY
"$python" -m ruff format -q nano/migrations; "$python" -m ruff check --fix -q nano/migrations
