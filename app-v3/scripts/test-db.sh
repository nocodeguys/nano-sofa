#!/usr/bin/env bash
# Prints the address of a Postgres for tests and local work. Starts one when needed:
# TEST_DATABASE_URL (as given) → installed Postgres 16+ → Docker.
set -euo pipefail
if [ -n "${TEST_DATABASE_URL:-}" ]; then echo "$TEST_DATABASE_URL"; exit; fi

port=5544
url="postgresql://nano@127.0.0.1:$port/postgres"
if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then echo "$url"; exit; fi

bin=$(ls -d /usr/lib/postgresql/*/bin /opt/homebrew/opt/postgresql@*/bin 2>/dev/null | sort -V | tail -1 || true)
if [ -n "$bin" ]; then
  folder=${TMPDIR:-/tmp}/nano-sofa-postgres
  as() { if [ "$(id -u)" = 0 ]; then su postgres -c "$1"; else bash -c "$1"; fi; }
  mkdir -p "$folder"
  if [ "$(id -u)" = 0 ]; then chown postgres "$folder"; fi
  [ -d "$folder/data" ] || as "$bin/initdb -D $folder/data -A trust -U nano" >&2
  as "$bin/pg_ctl -D $folder/data -o '-p $port -k $folder -c listen_addresses=127.0.0.1 -c fsync=off' -l $folder/log -w start" >&2
elif docker info >/dev/null 2>&1; then
  docker run -d --name nano-sofa-test-db -p "127.0.0.1:$port:5432" -e POSTGRES_USER=nano \
    -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16-alpine >&2
  until docker exec nano-sofa-test-db pg_isready -U nano >/dev/null 2>&1; do sleep 0.5; done
else
  echo "No Postgres found. Install PostgreSQL 16 or Docker, or set TEST_DATABASE_URL." >&2
  exit 1
fi
echo "$url"
