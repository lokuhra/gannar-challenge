# T80 (lane A): acceptance-criteria traceability

No containers, no public URL. First `git merge main`.

Create `docs/ca-traceability.md`: a table with one row per acceptance criterion of `specs/001-challenge-requirements.md` (CA-1...), `specs/002-risk-model.md`, `specs/003-wallet-api.md`, `specs/004-apps.md` and `specs/005-deploy-and-ops.md`: the criterion, the test file and test name that proves it (verify each exists with Grep), the saved evidence run, and the status (proven, partly, not proven, owner action). Be honest: criteria that are only proven on the local stack, or not yet proven (public 1,000 req/s, video, public repo), must say so. If a criterion has no test, add a failing test first and then make it pass only when the behaviour already exists; if the behaviour is missing, write it in the final report instead of weakening the criterion.
Link the file from README.md and README.es.md next to INDEX.md. Run `scripts\pnpm.cmd typecheck` and `scripts\pnpm.cmd -r lint` at the repo root, COMMIT and report the commit. Edit files only with Edit and Write.
