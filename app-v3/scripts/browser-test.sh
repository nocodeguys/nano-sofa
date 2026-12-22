#!/usr/bin/env bash
# Starts a fresh copy of the app (own database, own files, fake AI) and runs the
# browser tests of frontend/e2e against it.   scripts/browser-test.sh [test file…]
set -euo pipefail
cd "$(dirname "$0")/.."
export PORT=${PORT:-8099}
folder=$(mktemp -d)
export DATA_DIR="$folder/data" FAKE_AI=1 FAKE_AI_DELAY_S=${FAKE_AI_DELAY_S:-0.3} RETRY_WAIT_S=1 LOG_LEVEL=WARNING
server=$(scripts/test-db.sh)
export DATABASE_URL="${server%/*}/nano_browser_$PORT"
python=${PYTHON:-python3}
sql() { "$python" -c 'import sys, psycopg; psycopg.connect(sys.argv[1], autocommit=True).execute(sys.argv[2])' "$server" "$1"; }
sql "drop database if exists nano_browser_$PORT with (force)"
sql "create database nano_browser_$PORT"
[ -f frontend/dist/index.html ] || (cd frontend && npm run --silent build)

./dev > "$folder/app.log" 2>&1 & app=$!
finish() { kill "$app" 2>/dev/null || true; wait "$app" 2>/dev/null || true; sql "drop database if exists nano_browser_$PORT with (force)" || true; rm -rf "$folder"; }
trap finish EXIT
for _ in $(seq 120); do curl -fsS "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1 && break; sleep 0.25; done
curl -fsS "http://127.0.0.1:$PORT/healthz" >/dev/null || { cat "$folder/app.log"; exit 1; }

chromium=$(ls /opt/pw-browsers/chromium 2>/dev/null || true)
(cd frontend && BASE_URL="http://localhost:$PORT" CHROMIUM="$chromium" npx playwright test --trace off "$@") || { tail -40 "$folder/app.log"; exit 1; }
