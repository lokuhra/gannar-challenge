# T148 (lane A): the reserve counts the player's whole decision history under the wallet lock

Approved by the owner. Money path. Start from `main` on branch `loop-a/phase-0` (`git merge main` first). Start only after T147 is committed on its own branch.

`decide_reserve` runs `SELECT count(*) + 1 FROM decisions WHERE player_id = ...` to fill `decisions.request_count`, so its cost grows with every bet the player ever made. Replace it with a counter kept in the same transaction. Same values as today (accepted and rejected count; replays and conflicts do not; unknown players keep working), correct under concurrency, no new lock order or deadlock (the wallet row is already locked; `player_risk` is locked by the risk transaction, avoid it). Migration with backfill from existing decisions, grants for gannar_app and the back office, and a Down step. Red test first (the statement must not scan the history; numbering continues after backfill).

Money, concurrency and rules tests, full test, crash-mid-batch, smoke-prod, root lint. No load runs. Save runs with `node scripts/evidence.ts T148 <name> -- <command>`, keep the failed ones, commit and report. Edit files only with Edit and Write.

T147 (branch perf/T147-risk-round-trips, under review) already uses migration number 1766016010000: number yours 1766016011000.
