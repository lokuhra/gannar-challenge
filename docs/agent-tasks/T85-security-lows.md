# T85 (lane A): close the cheap Low findings

No public URL. Containers only for the DB tests (nobody runs k6 or crash now; check `docker ps`). First `git merge main`.

In the "Final pass" of docs/security-review.md the Lows S3, S4, S6, S7, S8 are open. For each: decide fix now or document as accepted. Fix the ones that cost under ~30 lines and do not touch money, locks, idempotency or the auth core, with a failing test first (red run saved with `node scripts\evidence.ts T85 <name> -- <command>`); anything that touches those goes back to the report as a proposal for the supervisor, not a change. Update the review file (status per finding) and decisions.md (next free D number). Run the full `scripts\pnpm.cmd -r test`, typecheck, lint and `node scripts/check-quality.ts`, save the run as evidence, COMMIT and report the commit. Edit files only with Edit and Write.
