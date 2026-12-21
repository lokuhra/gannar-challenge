# Deploy runbook (BOSGAME E5, compose project `gannar-challenge`)

Only the project `gannar-challenge` is ever touched: no prune, no global docker command, no other stack.

## Steps of a deploy

Run by the supervisor with the owner's OK: `node scripts/deploy-bosgame.ts --server user@host --ref <commit> --public-url https://...`
(`git archive` of the commit, scp, then `infra/prod/bosgame/deploy.sh` on the server). The script that runs is the one of
the current checkout (`HEAD`), also when `--ref` is an older commit; never run the script packed with an older commit by
hand, it may lack step 0. Inside `deploy.sh`, in order:

0. **Guard against an older tree (D166).** On a server with an earlier install, the script reads `pgmigrations` (starting
   postgres if it is stopped) and refuses a tree that lacks a migration already applied, or a list it cannot read. It runs
   before anything changes: no file, image or container of the running release is touched.
1. Unpack the archive into `$GANNAR_APP_DIR` (default `~/apps/gannar-challenge`), keeping `infra/prod/.env` and `infra/prod/secrets/`.
2. Create `infra/prod/.env` if missing, or add the secrets introduced later (see below).
3. Fix the tunnel token ownership (uid 65532) if `secrets/tunnel_token` exists; the tunnel profile starts only then.
4. `build` the images, tagged with the commit.
5. **Stop `api-1`, `api-2`, `api-3`** (N1 of the T67 review). A schedule migration marks the bets that keep
   the schedule they were priced on (4100 in `prefixture_bets`, 1766016005000 in `prelive_bets`); a reserve committed by an
   old-version replica after that marking would be decided on the new schedule. Web and proxy stay up while the migration
   runs (bets answer 503), but **expect a short full outage** in step 7: `up` removes every changed container, web included,
   before it starts the new ones. On a first deploy this step is a no-op.
6. `run --rm -T migrate`: the migration runs on its own, **before `up`**. `up` removes every changed container before it starts
   any, so a migration failing inside `up` would leave no old api replica to start again (T110).
7. `up -d --remove-orphans --wait`: `migrate` runs once more (advisory lock, nothing left to apply), then the new api replicas
   start through `depends_on`, then web, proxy, backup, tunnel.
8. Event liability sharding to K = 8 (`apps/api/db/ops/shard-event-liability.sql`): idempotent, a no-op once K >= 8.
   It runs after the new replicas are up; if it fails the deploy goes on with a warning.
9. Idempotent ops scripts: the deploy now applies them itself (T166), so a deploy never forgets one. The list is
   `apps/api/db/ops/idempotent.list` (today `live-min-odds.sql`, D182); `infra/prod/bosgame/run-ops.sh` runs each one as the
   owner role through the postgres container the migration uses, **after the migration and before `up` starts the api
   replicas** (between steps 6 and 7). Each script is a no-op once applied and never lowers a value an operator raised.
   `live-min-odds.sql` re-raises a live odds floor that an operator set below 1.05 to 1.05 on every deploy (intended: it is
   the policy floor, D182); with no live value and a `base` above 1.05 it writes live = base; a value above 1.05 is left alone by the script, but the hourly demo reset caps it at 1.05. If one
   fails, the ERR trap of step 6 leaves the replicas stopped and the deploy ends with `ops script <name> failed`; fix and deploy
   again. One-time scripts (`shard-event-liability.sql`, step 8) stay out of the list. Check it without touching a server:
   `node scripts/verify-deploy-ops.ts` (dev Postgres, throwaway database).
10. Recreate the proxy (Caddy does not watch its file and has no admin endpoint), so the routes are the ones of this commit.
11. `ps`, then local checks: `/health`, `/ready`, the play host `/` and the back-office host `/backoffice/login`.

If step 6 or 7 fails, the script reads `pgmigrations` again (D162). No new migration: it starts `api-1..3` (after a failed
step 6 they are still the old containers). A new one, or a list it cannot read: the replicas stay stopped and it prints the
command that starts the new images.

## Secrets `deploy.sh` generates

All in `infra/prod/.env` (mode 0600, never overwritten, never printed, never committed), random via `openssl rand -hex`:
`POSTGRES_PASSWORD`, `APP_DB_PASSWORD` (limited API login), `BACKOFFICE_DB_PASSWORD`, `DEMO_RESULT_SECRET`, `DEMO_SESSION_SECRET`,
`PLAYER_JWT_SECRET`, `PROVIDER_API_KEY` (first deploy only), plus `GANNAR_HTTP_PORT` (default 8580). An older `.env` gets the missing
ones appended. **Not generated:** `secrets/tunnel_token`, which the owner saves once. Hosts come from `PLAY_HOST` / `BACKOFFICE_HOST`
(defaults `gannar.sealwise.org`, `gannar-backoffice.sealwise.org`).

## Rollback

- **Code and images:** redeploy the previous commit with the same script (images are tagged by commit). That is the only rollback, and the script refuses it
  once a newer migration is applied (step 0).
- **Migrations: there is none.** Once wallets are USD and migrations 4000, 4100 and 1766016005000 are applied, the schema and the data are no longer
  readable by the old code, and no down migration exists. Rolling the code back across that point is not supported.
- **If the data is wrong,** restore the nightly `pg_dump` (custom format, 14 days, volume `backups`) with `pg_restore -d gannar <file>`
  into the project's postgres, accepting the loss of everything since that dump. Decide it with the owner; never improvise on live money.

## What the owner checks after

- The script ended with the five local checks answering 200 and `ps` shows every service healthy.
- `node scripts/smoke-prod.ts` against the public URL passes (front, API health, `/metrics` NOT public).
- Play host loads, a demo bet is accepted and the balance moves once; back office login works on its own host.
- `docker compose -p gannar-challenge ps` shows `api-1..3` running on the new commit tag.
- No bet was lost: the outage lasted only seconds, and a bet that got 503 was not charged (check the wallet history).
