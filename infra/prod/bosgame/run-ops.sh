#!/usr/bin/env bash
# Runs the idempotent ops scripts listed in <ops-dir>/idempotent.list (T166), each through the psql command given.
#
#   bash run-ops.sh <ops-dir> <psql command...>
#
# deploy.sh passes `docker compose ... exec -T postgres psql -U gannar -d gannar` (the owner role, the same container
# and credentials the migration uses); scripts/verify-deploy-ops.ts passes `docker exec -i <dev postgres> psql ...`.
# The SQL goes in through stdin, so no password or URL is on a command line or in a log. Stops at the first failure.
set -euo pipefail

OPS_DIR=${1:?usage: run-ops.sh <ops-dir> <psql command...>}
shift
[ "$#" -gt 0 ] || { echo "usage: run-ops.sh <ops-dir> <psql command...>" >&2; exit 2; }
LIST="$OPS_DIR/idempotent.list"
[ -f "$LIST" ] || { echo "ops list not found: $LIST" >&2; exit 1; }

while IFS= read -r line || [ -n "$line" ]; do
  name=${line%%#*}
  name=$(echo "$name" | tr -d '[:space:]')
  [ -n "$name" ] || continue
  if ! [[ "$name" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*\.sql$ ]] || [ ! -f "$OPS_DIR/$name" ]; then
    echo "ops script '$name' is not a plain .sql file name present in $OPS_DIR" >&2
    exit 1
  fi
  echo "ops script $name"
  if ! "$@" -v ON_ERROR_STOP=1 -q -f - < "$OPS_DIR/$name"; then
    echo "ops script $name failed: the deploy stops before any api replica serves traffic." >&2
    exit 1
  fi
done < "$LIST"
