# T129 (lane A): an early operation with another playerId must not slip past its reserve

Run `git merge main` first. Money path: be conservative. Runs after T127.

`lock_bet` (0300_wallet-operations.sql) locks only the wallet of the request's `playerId`, and nothing if that player has none. A debit, settle or cancel that arrives before its reserve **with another or an unknown playerId** shares no lock with `wallet_reserve`, so it can be parked after the reserve drained the inbox, or leave its tombstone after the reserve checked for it. Read in code by an outside review, not reproduced yet. Sequential behaviour: a mismatched debit/settle is dead-lettered INVALID_EVENT, a cancel tombstone rejects the reserve.

1. Red test first: reproduce it deterministically against Postgres (hold one transaction open) for settle and cancel. If it cannot happen, say why and stop.
2. Fix with a new migration (never edit an applied one), e.g. a transaction advisory lock on the reserveId taken by reserve, debit, settle and cancel, with one lock order across all paths including expiry, closing and drain (state it; no new deadlock). Measure the cost on reserve. Decision D-number, spec 003 line.
3. Also: the k6 report text "Does not prove: behaviour on the multi-replica stack" is printed for runs that did use it; say what the run really used. Add a few literal prompts (or the path to them) to AI.md.
4. All money and concurrency tests, crash-mid-batch and root lint. Save runs with `node scripts/evidence.ts T129 <name> -- <command>`, commit on your branch and report. Edit files only with Edit and Write.
