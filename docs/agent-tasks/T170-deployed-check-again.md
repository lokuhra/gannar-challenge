# T170 (lane B): repeat the deployed UI check on the new deploy (e6ff429)

Edit files only with Edit and Write. `git merge main` first. The server now runs T168: `GET /api/player/me` without a session answers 200 `{"authenticated":false}`.
1. Run `apps/web/e2e/deployed-check.spec.ts` against the two production hosts as in T167 (same rules: never player1..player5, back office read-only). Update the spec so it now asserts NO console error at all (the 401 exclusion goes away) and no failed network request on a visitor page load in en, es, pt.
2. Look at the screenshots in `docs/video/deployed/` one by one and report anything wrong by eye (layout, wording, missing translation, the closed live market if one shows).
3. Evidence via `node scripts/evidence.ts T170 <name> -- <command>`; the failing runs stay. Commit and report. Do not run anything else against production.
