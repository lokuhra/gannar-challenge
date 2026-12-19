# T91 (lane A): publish the T60 numbers

No containers, no public URL. First `git merge main` (the T60 evidence is there, all from 2026-12-19 on main 935299a, local 3-replica stack, agents idle).

Update README.md and README.es.md (load numbers and their links, "Known limits and honest numbers"), docs/test-evidence/INDEX.md, docs/ca-traceability.md and the T58/T60 entries in IMPLEMENTATION_PLAN.md. Read the figures from the files, do not copy them from this text:
- `*T60-k6-all-full-rate-FAIL.txt` and the T16 notes of 1134-1141: reserve-1000rps (5 min), same-player-burst, retry-storm, settle-storm pass; hot-event fails with K = 1, which is NOT the production setting.
- `*T60-k6-hot-event-k8-FAIL.txt` and `20261219T1150-T16-hot-event.md`: K = 8 as in production, p99 and no errors pass; `dropped_iterations` still fails on this machine. Say so; T60 stays not fully met.
- `*T60-chaos-all-pass.txt` and `*T60-chaos-all-2-pass.txt` with the T17 notes: kill-replica and replica-down at the offered rate passed twice in a row (100 % success, reserve p99 under 300 ms). This meets the T58 acceptance in these two runs; the earlier runs did not (3/5 and 2/6, D147). State both facts. restart-stack: money intact, k6 thresholds crossed while PostgreSQL is down.
Run `scripts\pnpm.cmd -r test` (a test reads the READMEs), typecheck and `-r lint`, COMMIT and report the commit. Edit files only with Edit and Write.
