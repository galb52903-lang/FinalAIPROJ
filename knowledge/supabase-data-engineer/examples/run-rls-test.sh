#!/usr/bin/env bash
# Runs the migration and the RLS tests on a throwaway local Postgres (no Supabase account needed).
# Usage: bash knowledge/supabase-data-engineer/examples/run-rls-test.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PGBIN="$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)"
DATA="$(mktemp -d)"; SOCK="$(mktemp -d)"
cleanup() { "$PGBIN/pg_ctl" -D "$DATA" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$DATA" "$SOCK"; }
trap cleanup EXIT
if [ "$(id -u)" = 0 ]; then RUN="runuser -u postgres --"; chown postgres "$DATA" "$SOCK"; else RUN=""; fi
$RUN "$PGBIN/initdb" -D "$DATA" -U postgres >/dev/null
$RUN "$PGBIN/pg_ctl" -D "$DATA" -o "-k $SOCK -c listen_addresses=''" -l "$DATA/log" start >/dev/null
PSQL="$RUN psql -h $SOCK -U postgres -v ON_ERROR_STOP=1 -q"
$PSQL -c "create database circlo"
$PSQL -d circlo < "$HERE/supabase-shim.sql"
$PSQL -d circlo < "$HERE/0001_profiles_listings.sql"
$PSQL -d circlo < "$HERE/0002_ai_usage_rpc.sql"
$PSQL -d circlo < "$HERE/rls-test.sql"
