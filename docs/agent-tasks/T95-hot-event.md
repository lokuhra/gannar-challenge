# T95 (lane A): hot-event drops iterations at 1,000 req/s with K = 8

First `git merge main`. Containers and k6 allowed (nobody else is measuring; check `docker ps`). Do not call the public URL.

`docs/test-evidence/20261219T1151-T60-k6-hot-event-k8-FAIL.txt`: K = 8 (applied with apps/api/db/ops/shard-event-liability.sql), p99 162 ms, no errors, but dropped_iterations 102 > 60. Find out why iterations are dropped (first seconds only? k6 preAllocatedVUs warm-up? pool or lock waits on the 8 shards? GC?), with measurements saved as evidence. A fix in the service is welcome if it keeps every money and risk rule and lock order; a change in the k6 VU pre-allocation is acceptable only if you prove the drops come from the load generator itself (show it), and the threshold value is never changed. If it cannot be met on this machine, write the measured reason in the README "Known limits" (en and es). Anything touching wallet_reserve or locks: report before implementing.
Full `scripts\pnpm.cmd -r test`, typecheck, `-r lint`, `down -v` after, COMMIT and report. Edit files only with Edit and Write.
