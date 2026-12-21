# T168 (lane B): a visitor must not see red 401 errors in the browser console

Finding of T167: every page load of a visitor calls `GET /api/player/me` and gets 401 (three times per load); Chrome prints it as a console error. Reviewers open the dev tools. Edit files only with Edit and Write. `git merge main` first.

1. Make `GET /api/player/me` answer 200 with `{ "authenticated": false }` when there is no session, and keep the authenticated body unchanged (add `authenticated: true` only if the client needs it; prefer additive). The BFF stays the only place that decides this; no cookie or token behaviour changes, and every other protected route still answers 401 without a session.
2. Red-first: update the BFF tests, the client code that reads `/me` (TanStack Query, Zustand store, login prompt in "My bets") and the e2e specs that expected 401; add a test that an anonymous visitor page load produces no failed network request and no console error on home, match and back office login in en, es and pt.
3. Make the contract change visible: tell the supervisor in the report exactly what changed in the BFF route so `contracts/openapi.yaml` (supervisor-owned) can be updated.
4. Full web check (lint, typecheck, unit tests, build, e2e against the local stack) with evidence via `node scripts/evidence.ts T168 <name> -- <command>`; verify counts are not zero. No production access. Commit and report.
