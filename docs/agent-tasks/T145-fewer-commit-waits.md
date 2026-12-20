# T145 (lane A): experiment, two changes to wait less on commits. NOT to be merged until measured

Approved by the owner as an experiment on a separate branch. Start with `git switch -c perf/T145-commit-waits main` in your worktree; do not put any of this on loop-a/phase-0. When you finish, commit and switch back to loop-a/phase-0.

Two separate commits, so each can be measured and dropped alone:

1. Risk transaction only: `SET LOCAL synchronous_commit = off` in the transaction that applies a risk outbox event (`RiskService.apply`). Money transactions (reserve, debit, settle, cancel, expiry), overrides, rule publications and dead letters stay synchronous. The reason it is safe must be written in the code and docs/decisions.md: the claim (outbox delete) and the counters update are one transaction, so a crash that loses it also keeps the outbox row, which the sweeper applies again, and committed rows are visible to the next reserve immediately. Red test first: the risk transaction runs with it off, the other transactions with it on. Add a test that an event is still counted exactly once by inline plus sweep.
2. PostgreSQL `commit_delay=200` and `commit_siblings=10` in infra/dev/docker-compose.stack.yml and infra/prod/docker-compose.yml. `synchronous_commit` and `fsync` stay on.

Risk, rules and money tests, full test, root lint. No load runs (the supervisor measures). Save runs with `node scripts/evidence.ts T145 <name> -- <command>` and report both commit hashes. Edit files only with Edit and Write.
