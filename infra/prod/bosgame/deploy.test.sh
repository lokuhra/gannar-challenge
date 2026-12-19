#!/usr/bin/env bash
# Tests what deploy.sh does when a step fails after the api replicas are stopped (T109). `docker`, `rsync`,
# `openssl` and `curl` are fakes on the PATH; run it in a container so no real stack is ever reachable:
#
#   docker run --rm --network none -v "<repo>:/work:ro" -w /work <node image> bash infra/prod/bosgame/deploy.test.sh
set -uo pipefail

SCRIPT=$(cd "$(dirname "$0")" && pwd)/deploy.sh
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
mkdir -p "$root/bin" "$root/source/infra/prod" "$root/source/apps/api/db/ops"
touch "$root/source/infra/prod/docker-compose.yml" "$root/source/apps/api/db/ops/shard-event-liability.sql"
tar -czf "$root/source.tar.gz" -C "$root/source" .

cat > "$root/bin/docker" <<'FAKE'
#!/usr/bin/env bash
echo "docker $*" >> "$FAKE_LOG"
case "$*" in
  *pgmigrations*)
    [ -f "$FAKE_DB" ] || exit 1
    cat "$FAKE_DB"
    ;;
  *"up -d --remove-orphans"*)
    case "$FAKE_UP" in
      ok) echo new >> "$FAKE_DB" ;;
      fails-before-migrating) exit 1 ;;
      fails-after-migrating) echo new >> "$FAKE_DB"; exit 1 ;;
      fails-and-database-is-gone) rm -f "$FAKE_DB"; exit 1 ;;
    esac
    ;;
esac
FAKE
printf '#!/usr/bin/env bash\ncp -r "${@: -2:1}." "${@: -1}"\n' > "$root/bin/rsync"
printf '#!/usr/bin/env bash\necho 0123456789abcdef\n' > "$root/bin/openssl"
printf '#!/usr/bin/env bash\nexit 0\n' > "$root/bin/curl"
chmod +x "$root"/bin/*

failures=0
check() { # <description> <command...>
  local description=$1
  shift
  if "$@"; then echo "  ok   $description"; else echo "  FAIL $description"; failures=$((failures + 1)); fi
}
restarted() { grep -q ' start api-1 api-2 api-3' "$FAKE_LOG"; }
not_restarted() { ! restarted; }
says() { grep -qi -- "$1" "$root/output"; }
failed() { [ "$status" -ne 0 ]; }
succeeded() { [ "$status" -eq 0 ]; }

deploy() { # <what the fake `up` does>
  echo "case: $1"
  export FAKE_UP=$1 FAKE_LOG="$root/$1.log" FAKE_DB="$root/$1.db"
  echo previous > "$FAKE_DB"
  : > "$FAKE_LOG"
  PATH="$root/bin:$PATH" GANNAR_APP_DIR="$root/$1" bash "$SCRIPT" "$root/source.tar.gz" abc1234 > "$root/output" 2>&1
  status=$?
}

deploy ok
check "the deploy succeeds" succeeded
check "nothing restarts the old replicas" not_restarted

deploy fails-before-migrating
check "the deploy fails" failed
check "the old replicas start again: the schema is unchanged" restarted

deploy fails-after-migrating
check "the deploy fails" failed
check "the old replicas stay stopped: the schema is new" not_restarted
check "it says a migration was applied" says "new migration was applied"
check "it says what to do" says "up -d"

deploy fails-and-database-is-gone
check "the deploy fails" failed
check "the old replicas stay stopped: the schema is unknown" not_restarted
check "it says it could not read the migrations" says "could not read"

echo "failed checks: $failures"
[ "$failures" -eq 0 ]
