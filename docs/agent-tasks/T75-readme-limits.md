# T75 (lane B): "Known limits and honest numbers" in the READMEs

No containers and no public URL (the supervisor is measuring production). First `git merge main`.

Add a section "Known limits and honest numbers" to `README.md` and `README.es.md` (same content, Spanish in the second):

- K=8 event-liability shards mean the rule editor cannot lower the event cap at runtime (D142, D151).
- The T58 target (0% errors and reserve p99 < 300 ms with replicas killed under load) was not met in every run; money was exact in every run (see decisions D147 and the T58 evidence).
- The public load test runs at 5 req/s because of the per-IP BFF limit and does not prove 1,000 req/s (docs/public-load-test.md). The 1,000 req/s proof is the local stack run (T16).
- Results so far: T61 from the owner's PC passed (docs/test-evidence/20261219T0534-T61-public-load.md: bet p99 114 ms, settle p99 78 ms, 0 unexpected errors, production reconciliation clean in 20261219T0538-T61-prod-reconciliation-pass.txt); crash test and k6 at 30% pass.
- Native date inputs show mm/dd/yyyy.
- Anonymous GET /api/player/me answers 401 and logs one console line per page (session probe).

Link the evidence files. Run `scripts\pnpm.cmd typecheck` and `scripts\pnpm.cmd -r lint` at the repo root, COMMIT, and report the commit. Edit files only with Edit and Write.
