# T139 (lane A): findings of the independent review of T135 (43c8c38): verdict GO, not merged yet

Run `git merge main` first. Money and rules path.

1. Medium: the level is read twice (the wrapper of migration 1766016009000 reads player_risk, then the renamed decision function reads it again), neither under a lock that RiskService or OverrideService take. A level change between the two reads checks the daily limit with another level (LOW limit on a bet stored as HIGH), or skips it (wrapper saw BLOCKED). Read the level once. Red test first. The migration is not applied anywhere yet: you may fix it in place.
2. Low: test the migration backfill on a database that has ledger rows; test settle before debit, parked settle drained by a reserve, replay of a DAILY_LOSS_LIMIT rejection and a UTC midnight straddle.
3. Low: replays and conflicting reserves now queue on the wallet lock before answering. If the check can live after the operations-key claim without weakening atomicity, move it.
4. Nits: apps/api/test/naive/t40a-unscaled-sql-limits.sql still replaces decide_reserve and so drops the daily check; `LimitValueSchema =z` spacing.

Money, concurrency and rules tests, crash-mid-batch, smoke-prod, root lint. Save runs with `node scripts/evidence.ts T139 <name> -- <command>`, commit on your branch and report. Edit files only with Edit and Write.
