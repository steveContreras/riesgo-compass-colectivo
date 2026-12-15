#!/usr/bin/env bash
# Applies the app's migrations, then local seed files, each exactly once and in name order.
set -euo pipefail
q() { psql -v ON_ERROR_STOP=1 -qAt "$@"; }
until pg_isready -q; do sleep 1; done
q -c "create schema if not exists selfhost; create table if not exists selfhost.migrations (name text primary key, applied_at timestamptz not null default now());"
apply() { # dir prefix
  shopt -s nullglob
  for f in "$1"/*.sql; do
    name="$2$(basename "$f")"
    [ -n "$(q -c "select 1 from selfhost.migrations where name = '$name'")" ] && continue
    echo "applying $name"
    q -1 -f "$f" -c "insert into selfhost.migrations (name) values ('$name')"
  done
}
apply /migrations ""
apply /seed "seed/"
q -c "notify pgrst, 'reload schema'"
echo "database up to date"
