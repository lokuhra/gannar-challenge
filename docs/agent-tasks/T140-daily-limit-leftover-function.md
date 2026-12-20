# T140 (lane A): close the last notes of the T139 review (verdict GO), then T135+T138+T139 get merged

Run `git merge main` first. Migration 1766016009000 is not applied anywhere you need to keep: fix it in place.

1. `decide_reserve_before_daily_loss` is still executable by `gannar_app` and reserves with no daily check. Revoke it after the rename; the Down step must grant it back. Add it to `APP_DENIED` in `apps/api/test/db/function-grants.test.ts` (red first). Down then up must leave reserves working for `gannar_app`.
2. Add a test for the daily limit on a `live` bet, and a reconciliation check of `player_daily_loss` against the ledger (in the reconciliation the tests already run).
3. `loadtest/stalls*` header says "It reads only" but it runs `CREATE EXTENSION IF NOT EXISTS pg_stat_statements`: say so.

Money and rules tests, full test, root lint, smoke-prod. Save runs with `node scripts/evidence.ts T140 <name> -- <command>`, commit on your branch and report. Edit files only with Edit and Write.
