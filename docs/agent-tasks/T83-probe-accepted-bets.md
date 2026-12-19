# T83 (lane A): the latency probe must place accepted bets

No containers, no public URL. First `git merge main`.

Your T81 finding: the 10-minute public run (docs/test-evidence/20261219T0601-T59-latency-public-after-probe-fix-FAIL.txt) had 449 bets all REJECTED with EVENT_CLOSED, so settle was never measured. EVENT_CLOSED is per player and per 90-minute instance of the demo event (D-numbers around decisions.md line 615 and 641): the probe's one player had already settled the open PRE matches in earlier runs. Fix with a failing test first:
1. The probe picks, for each round, a (player, PRE match) pair likely open: rotate the demo accounts player1..5 (login each once, keep each cookie), and when a bet answers EVENT_CLOSED mark that (player, match) as burnt for the rest of the run and go to the next one.
2. Count accepted, rejected-by-reason, and report them in the evidence; the CA-5 verdict says "not measured" for settle only when no bet was accepted, and the exit code is non-zero in that case (unchanged).
3. Keep total request rate (about 4 req/s) and the p99 < 300 ms threshold. Do not add retries that raise the rate.
Run `scripts\pnpm.cmd typecheck` and `scripts\pnpm.cmd -r lint` at the repo root, COMMIT and report the commit. Edit files only with Edit and Write.
