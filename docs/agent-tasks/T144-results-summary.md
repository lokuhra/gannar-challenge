# T144 (lane A): final load figures in the documents

Run `git merge main` first. Figures measured on 2026-12-20 on the final code, quiet developer PC, stack and k6 on the same machine. Evidence in docs/test-evidence: *-T143-quiet-suite-FAIL, *-T143-official-1200-pass, *-T143-chaos-final-pass, *-T143-stalls-{1000,1200,1500}-*, *-T143-top-statements-1500-*.

1. A one-screen results summary near the top of README.md and README.es.md: 1,000 req/s 5 min all thresholds pass (996/s, reserve p99 46.6 ms); 1,200 req/s 5 min all pass (1,194.6/s, reserve p99 92.8 ms); money reconciled clean after every run; chaos: replica kills 100% success, full stack restart errors while down, nothing lost or duplicated. Read every figure from the evidence, not from this text.
2. State the limits honestly: hot-event passes latency and errors but fails dropped_iterations (142 > 60); 1,500 req/s fails (PostgreSQL CPU bound, commits queueing on WAL flush, k6 competing on the same machine); the BOSGAME server is much slower than the PC (keep the existing figures and say they are of an older commit).
3. Update the performance sections, docs/self-check.md and anything else that quotes older figures or says the stall cause is unknown; do not claim the cause of the earlier stalls was found (they did not reproduce on a quiet machine).

Root lint. Commit on your branch and report. Edit files only with Edit and Write.
