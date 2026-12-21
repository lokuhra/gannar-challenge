# T166 (lane A): the deploy applies the idempotent ops scripts, so a deploy never forgets T164

Edit files only with Edit and Write. `git merge main` first. Context: `apps/api/db/ops/live-min-odds.sql` (T164) must run once per environment after migrations; today only `docs/deploy-runbook.md` step 9 says so.

1. Read `infra/prod/bosgame/deploy.sh` (and `scripts/deploy-bosgame.ts`). Add a step after the migrations and before the API replicas start serving: run the ops scripts that are declared idempotent (an explicit list in one place, starting with `live-min-odds.sql`; not every file of `db/ops/`, `shard-event-liability.sql` and the others are one-time) as the owner role through the same container/credentials the migration step uses. No secrets in the repo or in logs.
2. The step must be safe to repeat (a second deploy changes nothing and writes no second audit row), must stop the deploy with a clear message if the script fails (before traffic is served), and must never lower a value an operator already raised.
3. Verify without touching any real server: a test or script that runs deploy.sh's step against the dev Postgres (`infra/dev/docker-compose.yml`, stop it afterwards only if you started it) twice and checks the rule set version and audit rows after each run. Red first where it makes sense. Save evidence with `node scripts/evidence.ts T166 <name> -- <command>`; verify counts are not zero.
4. Update `docs/deploy-runbook.md` step 9 (now automatic) and add a line to `IMPLEMENTATION_PLAN.md`. Commit and report. Do not run anything against BOSGAME and do not deploy.
