# T133 (lane A): money functions executable by PUBLIC (F1 of docs/review-t129.md)

Run `git merge main` first. F1: the per-schema default REVOKE of migration 1766016002000 has no effect in PostgreSQL, so newer functions (wallet_debit, wallet_cancel, wallet_reserve_core, lock_reserve_id, and any other) are executable by PUBLIC, gannar_backoffice included. Confirm on a real database, red test first (check every function the back office role must not execute, so a future function is covered too), fix with a migration, keep the app role working. Also F2: a test of the lock order with the closing lock if it is cheap.

Run all money tests, backoffice tests, smoke-prod and root lint; no full-rate load (the supervisor runs it). Save runs with `node scripts/evidence.ts T133 <name> -- <command>`, commit on your branch and report. Edit files only with Edit and Write.
