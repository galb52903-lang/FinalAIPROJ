#!/usr/bin/env bash
# Applies every migration in supabase/migrations/ (in file-name order) to a throwaway local Postgres,
# on top of tests/db/supabase-shim.sql, then runs tests/db/rls.test.sql. No Supabase account, no keys.
# Usage (from the repo root): bash tests/db/run-db-tests.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
PGBIN="$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)"
DATA="$(mktemp -d)"; SOCK="$(mktemp -d)"
cleanup() { "$PGBIN/pg_ctl" -D "$DATA" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$DATA" "$SOCK"; }
trap cleanup EXIT
if [ "$(id -u)" = 0 ]; then RUN="runuser -u postgres --"; chown postgres "$DATA" "$SOCK"; else RUN=""; fi
$RUN "$PGBIN/initdb" -D "$DATA" -U postgres -E UTF8 --locale=C.UTF-8 >/dev/null
$RUN "$PGBIN/pg_ctl" -D "$DATA" -o "-k $SOCK -c listen_addresses=''" -l "$DATA/log" start >/dev/null
PSQL="$RUN psql -h $SOCK -U postgres -v ON_ERROR_STOP=1 -q"
$PSQL -c "create database circlo"
$PSQL -d circlo < "$HERE/supabase-shim.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "apply $(basename "$f")"
  $PSQL -d circlo < "$f"
done
$PSQL -d circlo -t < "$HERE/rls.test.sql" | grep -v -E "^\s*$" | tail -1
# supabase/seed.sql: demo data only, applied twice (idempotent), must not create auth users.
USERS_BEFORE="$($PSQL -d circlo -t -c "select count(*) from auth.users")"
$PSQL -d circlo < "$ROOT/supabase/seed.sql"
$PSQL -d circlo < "$ROOT/supabase/seed.sql"
USERS_AFTER="$($PSQL -d circlo -t -c "select count(*) from auth.users")"
[ "$USERS_BEFORE" = "$USERS_AFTER" ] || { echo "FAIL: seed.sql created auth users"; exit 1; }
$PSQL -d circlo -t < "$HERE/seed.test.sql" | grep -v -E "^\s*$" | tail -1
