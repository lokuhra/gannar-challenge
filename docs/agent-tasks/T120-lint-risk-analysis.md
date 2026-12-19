# T120 (lane A): lint is red on main

Run `git merge main` first. `pnpm lint` at the root fails with 12 errors in apps/api/bench/risk-analysis.ts (see docs/test-evidence/*-T45-main-lint-after-t119-FAIL.txt): T117 was reported green without the root lint.

Fix them by restructuring, with no eslint-disable and no change to the rules. The script's printed numbers must be identical before and after (save both outputs), since docs/risk-justification.md quotes them. Then run the root `scripts\pnpm.cmd lint` and typecheck, save with `node scripts/evidence.ts T120 <name> -- <command>`, commit on your branch and report. Edit files only with Edit and Write.
