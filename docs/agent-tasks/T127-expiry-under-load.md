# T127 (lane A): hot-event must pass while abandoned holds are expiring

Run `git merge main` first. The owner asked for this fix. It touches the money path: be conservative.

Problem: in `node loadtest/run.ts all`, hot-event runs while the holds of reserve-1000rps expire and fails (503s, reserve p99 1675 ms; `*-T125-k6-all-clean-machine-FAIL`); alone it passes. See D158, D159, D160 and loadtest/expiring.ts.

1. Reproduce with loadtest/expiring.ts and measure where the time goes (lock waits, event liability shards, batch size, pool, the 503 source) before changing anything.
2. Fix the cause. Invariants: no double release, no negative balance or counter, debit/settle/cancel refuse an expired hold from the TTL on, hard limits still atomic, every expired hold is released in bounded time (state the bound), crash safe. Prefer the smallest change; a migration only if unavoidable (an already applied one is never edited). Red test first, decision number D168+.
3. Verify: all money and concurrency tests, crash-mid-batch, then on a quiet machine `loadtest/run.ts all` on the multi-replica stack with K=8 (apps/api/db/ops/shard-event-liability.sql), twice, and chaos all. No threshold, rate or scale is lowered. If it cannot pass without weakening an invariant, stop, report with numbers and change nothing.
4. Update the documents T126 touched with the result. Root lint passes. Save runs with `node scripts/evidence.ts T127 <name> -- <command>`, commit on your branch and report. Edit files only with Edit and Write.

The owner is using the machine. Do steps 1 and 2 plus the money, concurrency and crash tests, commit and report with your expiring.ts numbers. Do not run `loadtest/run.ts all` or `chaos all` yet: the supervisor tells you when the machine is quiet (that run and step 4 will be a follow-up task).
