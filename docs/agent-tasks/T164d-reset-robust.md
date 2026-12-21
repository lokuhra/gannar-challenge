# T164d (lane A): two low findings of the last review of T164c

Edit files only with Edit and Write. `git merge main` first (T164, T164b, T164c, T166 are merged there).

1. `keepPolicyLiveFloor` (`apps/api/src/demo/baseline-rules.ts`) calls `parseOdds`, which throws on a stored value the odds pattern rejects; that would abort `restoreBaselineRules` before `clearOverrides` and `purgeExpired`, so no hourly run would clear overrides or purge sessions. Catch it and fall back to the baseline value, with a red-first test (an unparseable active live floor: the reset still runs, clears overrides and publishes the baseline).
2. Pin `LIVE_ODDS_POLICY_FLOOR` (`apps/api/src/demo/live-floor.ts`) to the literals in `apps/api/db/ops/live-min-odds.sql` with a small test that reads the SQL file and compares. Also make the script honour `minOdds.base`: when no live value exists and base is above 1.05, write live = base (never looser than base), with a case in `scripts/verify-deploy-ops.ts`.
3. Full check on the committed tree with evidence via `node scripts/evidence.ts T164d <name> -- <command>` (commit first; verify counts are not zero). Commit and report. Nothing against BOSGAME.
