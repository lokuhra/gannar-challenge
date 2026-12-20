# T157b (lane A): close the review findings of T157

Branch `perf/T157-expiry-backoff` (commit 504ec84). The independent review says GO on money safety. Fix these, nothing else. Edit files only with Edit and Write.

1. `specs/003-wallet-api.md` and D181: state the truth. Under a sustained queue above 10 the expirer drains about 22 holds/s (5 per 250 ms plus 25 per 10 s); a due hold can wait for as long as the load lasts, it is never skipped or released twice, and it fails closed. Remove the old "HOLD_TTL + 5 s + backlog / drain rate" sentence or make it match; a run releases at most 400 holds in loaded mode (80 batches x 5), not 2,000. Say that the threshold (10 waiting) is 30 times lower than the shedding threshold (300) on purpose.
2. Treat a non-number `waitingCount` as idle (`Number.isFinite`), with a test.
3. Add a test that races a due hold against a debit of the same bet and ends with exactly one outcome and exact balances.
4. Run the crash-mid-batch check the task T157 asked for and save it as evidence.
5. Full check (lint, typecheck, tests) with evidence via `node scripts/evidence.ts T157b <name> -- <command>`; verify test counts are not zero. Commit on the branch and report. Do not merge and do not run load tests (the supervisor measures).
