# T96 (lane B): stale figures and the public k6 provider command

**No containers** (lane A is load testing). First `git merge main`.

1. AI.md: fix every stale figure you listed (simulator profile results, open Lows, decision/commit/test counts, T59, full-rate numbers), reading each from the files or `git`; do not guess.
2. IMPLEMENTATION_PLAN.md T59 state: passing run from BOSGAME (`*-T59-latency-public-from-bosgame-pass.txt`, settle n=5 thin) and 305 ms bet p99 from the owner's PC; say both, tick only if the acceptance text is met.
3. The documented k6 provider command against the public URL cannot read its end reconciliation (the player host answers 404 to /v1/backoffice*) and exits 1. Fix in loadtest/run.ts with a test first (accept a back-office URL, e.g. BACKOFFICE_URL, for login and reconciliation) and update the documented command. loadtest/ is normally lane A's: the supervisor allows this change. Unit tests may run only as host `node` with no containers; if the test needs the container runner, write it, say so, and the supervisor runs it.
COMMIT and report. Edit files only with Edit and Write.
