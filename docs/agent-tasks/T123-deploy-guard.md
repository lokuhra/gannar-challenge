# T123 (lane A): deploy guard and runbook (F3, F4 of docs/predeploy-review.md)

Run `git merge main` first.

1. F3: deploy.sh refuses, before stopping anything, a tree that lacks a migration already applied in the database. Red test first in deploy.test.sh.
2. F4: fix runbook step 5.
3. Lane B is running the web e2e: no benchmarks, k6 or crash tests. Run the root lint too. Save runs with `node scripts/evidence.ts T123 <name> -- <command>`, commit on your branch and report. Edit files only with Edit and Write.
