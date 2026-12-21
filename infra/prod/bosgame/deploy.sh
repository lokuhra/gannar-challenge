#!/usr/bin/env bash
# Deploys the Gannar challenge on the BOSGAME E5 from a source archive (scripts/deploy-bosgame.ts uploads it):
#
#   bash deploy.sh /tmp/gannar-deploy.tar.gz <commit>
#
# - Unpacks into $GANNAR_APP_DIR, keeping infra/prod/.env and infra/prod/secrets/.
# - First time: creates infra/prod/.env with random secrets (never overwritten, never printed).
# - Builds the images and starts ONLY the compose project `gannar-challenge`; no other stack is touched
#   (no --remove-orphans outside this project, no prune, no global docker commands).
# - The tunnel connectors start when infra/prod/secrets/tunnel_token exists (owner saves the token once).
set -euo pipefail

ARCHIVE=${1:?usage: deploy.sh <archive.tar.gz> <commit>}
COMMIT=${2:?usage: deploy.sh <archive.tar.gz> <commit>}
APP_DIR=${GANNAR_APP_DIR:-$HOME/apps/gannar-challenge}
PROD="$APP_DIR/infra/prod"
TUNNEL_UID=65532

staging=$(mktemp -d)
trap 'rm -rf "$staging"' EXIT
tar -xzf "$ARCHIVE" -C "$staging"
compose=(docker compose -p gannar-challenge -f infra/prod/docker-compose.yml --env-file infra/prod/.env)
export GANNAR_IMAGE_TAG="$COMMIT"
applied_migrations() {
  "${compose[@]}" exec -T postgres psql -U gannar -d gannar -v ON_ERROR_STOP=1 -tA \
    -c "SELECT coalesce(string_agg(name, ',' ORDER BY id), '') FROM pgmigrations" </dev/null 2>/dev/null
}
# There are no down migrations, and `checkOrder` accepts a tree whose migrations are a prefix of the applied ones: an
# older commit would run old code on the new schema. So refuse it here, before any file, image or container changes
# (T123, F3 of docs/predeploy-review.md). Runs on the earlier install; a stopped postgres is started to be asked.
refuse_older_tree() {
  cd "$APP_DIR"
  local table applied='' name
  # The table is empty on a first deploy that failed before migrating.
  migrations_table() {
    "${compose[@]}" exec -T postgres psql -U gannar -d gannar -v ON_ERROR_STOP=1 -tA \
      -c "SELECT to_regclass('pgmigrations')" </dev/null 2>/dev/null
  }
  table=$(migrations_table) ||
    { "${compose[@]}" up -d --no-recreate --wait postgres </dev/null && table=$(migrations_table); } &&
    { [ -z "$table" ] || applied=$(applied_migrations); } || {
    echo "deploy refused: could not read the applied migrations. Nothing was changed; fix postgres and deploy again."
    return 1
  }
  for name in ${applied//,/ }; do
    if [ ! -f "$staging/apps/api/db/migrations/$name.sql" ]; then
      echo "deploy refused: migration $name is applied in the database but $COMMIT does not have it."
      echo "Code cannot be rolled back past a migration (docs/deploy-runbook.md, Rollback). Nothing was changed."
      return 1
    fi
  done
}
if [ -f "$PROD/.env" ] && [ -f "$PROD/docker-compose.yml" ]; then
  (refuse_older_tree)
fi
mkdir -p "$APP_DIR"
rsync -a --delete --exclude /infra/prod/.env --exclude /infra/prod/secrets/ "$staging"/ "$APP_DIR"/

if [ ! -f "$PROD/.env" ]; then
  umask 077
  {
    echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
    echo "APP_DB_PASSWORD=$(openssl rand -hex 24)"
    echo "BACKOFFICE_DB_PASSWORD=$(openssl rand -hex 24)"
    echo "DEMO_RESULT_SECRET=$(openssl rand -hex 24)"
    echo "DEMO_SESSION_SECRET=$(openssl rand -hex 32)"
    echo "PLAYER_JWT_SECRET=$(openssl rand -hex 32)"
    echo "PROVIDER_API_KEY=$(openssl rand -hex 24)"
    echo "GANNAR_HTTP_PORT=${GANNAR_HTTP_PORT:-8580}"
  } > "$PROD/.env"
  echo "created $PROD/.env"
fi
# An .env of an earlier deploy: add the secrets introduced later
# (D124 limited API login, T66/D144 back-office login, D127 demo results, D913 demo player cookie and tickets, shared by both web replicas).
if ! grep -q '^APP_DB_PASSWORD=.' "$PROD/.env"; then
  echo "APP_DB_PASSWORD=$(openssl rand -hex 24)" >> "$PROD/.env"
fi
if ! grep -q '^BACKOFFICE_DB_PASSWORD=.' "$PROD/.env"; then
  echo "BACKOFFICE_DB_PASSWORD=$(openssl rand -hex 24)" >> "$PROD/.env"
fi
if ! grep -q '^DEMO_RESULT_SECRET=.' "$PROD/.env"; then
  echo "DEMO_RESULT_SECRET=$(openssl rand -hex 24)" >> "$PROD/.env"
fi
if ! grep -q '^DEMO_SESSION_SECRET=.' "$PROD/.env"; then
  echo "DEMO_SESSION_SECRET=$(openssl rand -hex 32)" >> "$PROD/.env"
fi
# T55 (D924): signs the player session JWT; generated here, never committed, the same on both web replicas.
if ! grep -q '^PLAYER_JWT_SECRET=.' "$PROD/.env"; then
  echo "PLAYER_JWT_SECRET=$(openssl rand -hex 32)" >> "$PROD/.env"
fi
mkdir -p "$PROD/secrets"
chmod 0700 "$PROD/secrets"

cd "$APP_DIR"
if [ -s "$PROD/secrets/tunnel_token" ]; then
  # cloudflared runs as 65532 (docker-compose.yml): only that uid may read the token, never everyone (T40b L3).
  # Without root on the host, a throwaway container of the stack's own pinned Caddy image does the chown.
  if [ "$(id -u)" -eq 0 ]; then
    chown "$TUNNEL_UID:$TUNNEL_UID" "$PROD/secrets/tunnel_token"
    chmod 0400 "$PROD/secrets/tunnel_token"
  else
    helper=$(grep -m1 -oE 'caddy:[^ ]+@sha256:[0-9a-f]{64}' infra/prod/docker-compose.yml)
    docker run --rm --network none --user 0:0 -v "$PROD/secrets:/secrets" --entrypoint /bin/sh "$helper" \
      -c "chown $TUNNEL_UID:$TUNNEL_UID /secrets/tunnel_token && chmod 0400 /secrets/tunnel_token"
  fi
  compose+=(--profile tunnel)
else
  echo "no tunnel token yet: the stack is reachable on 127.0.0.1 only"
fi
"${compose[@]}" build
# T67 N1: migration 4000 marks the open catalogue bets in prefixture_bets. A reserve committed by an OLD-version api
# replica after that marking would be decided on the new fixture. So the old replicas stop BEFORE the migration runs;
# the new ones start after `migrate` through depends_on. Only these three services of the gannar-challenge project stop:
# web and proxy stay up, so players see a few seconds of 503 on bets (never a bet decided twice). No-op on a first deploy.
# If a later step fails and no migration was applied (a failed one rolls back whole), bring the api replicas back
# instead of leaving the site answering 503 (review of 83900ef..main, M1). If one WAS applied, the old api must not
# run on the new schema: they stay stopped and the deploy says what to do (T109).
migrations_before=$(applied_migrations) || migrations_before=unknown
after_failed_up() {
  local migrations_after
  migrations_after=$(applied_migrations) || migrations_after=unknown
  if [ "$migrations_before" != unknown ] && [ "$migrations_after" = "$migrations_before" ]; then
    echo "deploy failed after stopping the api replicas, no migration was applied: starting them again"
    "${compose[@]}" start api-1 api-2 api-3 || true
    return
  fi
  if [ "$migrations_before" = unknown ] || [ "$migrations_after" = unknown ]; then
    echo "deploy failed and could not read the applied migrations: the api replicas stay stopped."
  else
    echo "deploy failed after a new migration was applied: the old api must not run on the new schema, the replicas stay stopped."
  fi
  echo "Fix the error above and run the deploy of $COMMIT again, or start its new images:"
  echo "  cd $APP_DIR && GANNAR_IMAGE_TAG=$COMMIT ${compose[*]} up -d --wait"
}
trap after_failed_up ERR
"${compose[@]}" stop api-1 api-2 api-3
# The migration runs on its own, before `up`: `up` removes every changed container before it starts any, so a
# migration failing inside it would leave no old api replica to start again (T110). `up` runs `migrate` once more
# through depends_on, with nothing left to apply.
"${compose[@]}" run --rm -T migrate </dev/null
# T166: the idempotent ops scripts (apps/api/db/ops/idempotent.list, today live-min-odds.sql, D182) run as the owner role
# through the same postgres container as the migration, before any api replica starts. A failure ends the deploy here
# (ERR trap above: the replicas stay stopped, nothing serves traffic on a half-applied rule set). Safe to repeat.
bash infra/prod/bosgame/run-ops.sh apps/api/db/ops "${compose[@]}" exec -T postgres psql -U gannar -d gannar
"${compose[@]}" up -d --remove-orphans --wait --wait-timeout 300
trap - ERR
# T54 (D142): event liability sharded 1 -> 8. Idempotent (no-op once K >= 8). If a counter already holds more
# than its new share it changes nothing: the deploy goes on with the current K and says so.
"${compose[@]}" exec -T postgres psql -U gannar -d gannar -v ON_ERROR_STOP=1 -q -f - < apps/api/db/ops/shard-event-liability.sql \
  || echo "warning: event liability not sharded (see the error above); run apps/api/db/ops/shard-event-liability.sql later"
# Compose does not recreate the proxy when only the Caddyfile changed, and Caddy does not watch its file:
# recreate it so every deploy serves the routes of this commit (a stale Caddyfile once hid new pages, T48).
# `caddy reload` cannot be used: the Caddyfile sets `admin off`, so Caddy has no admin endpoint to reload through.
"${compose[@]}" up -d --force-recreate --no-deps --wait --wait-timeout 120 proxy
"${compose[@]}" ps
# A key the .env does not set is not an error (set -e + pipefail would end the script): the default applies.
env_value() { grep -E "^$1=" "$PROD/.env" | tail -1 | cut -d= -f2 || true; }
port=$(env_value GANNAR_HTTP_PORT); port=${port:-8580}
play_host=$(env_value PLAY_HOST); play_host=${play_host:-gannar.sealwise.org}
backoffice_host=$(env_value BACKOFFICE_HOST); backoffice_host=${backoffice_host:-gannar-backoffice.sealwise.org}
# Loopback answers only /health and /ready (D914); the app is checked with each public Host header.
for path in /health /ready; do
  curl -fsS --retry 10 --retry-all-errors --retry-delay 2 -o /dev/null -w "GET $path -> %{http_code}\n" "http://127.0.0.1:$port$path"
done
curl -fsS --retry 10 --retry-all-errors --retry-delay 2 -o /dev/null -H "Host: $play_host" -w "GET / (Host $play_host) -> %{http_code}\n" "http://127.0.0.1:$port/"
curl -fsS --retry 10 --retry-all-errors --retry-delay 2 -o /dev/null -H "Host: $backoffice_host" -w "GET /backoffice/login (Host $backoffice_host) -> %{http_code}\n" \
  "http://127.0.0.1:$port/backoffice/login"
