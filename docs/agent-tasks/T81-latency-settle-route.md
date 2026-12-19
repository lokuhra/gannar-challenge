# T81 (lane A): latency probe measures settle as its own route

No containers, no public URL. First `git merge main`.

`scripts/latency-public.ts` records the settle call under the route name `wallet`, while the p99 check (CA-5) expects `bet` and `settle`: the report in `docs/test-evidence/20261219T0601-T59-latency-public-after-probe-fix-FAIL.txt` says "not measured: settle". Fix with a failing test first: the probe records settle as `settle`, and the CA-5 check reports bet and settle separately, with n per route. Keep the p99 < 300 ms threshold and the exit code. Also report in the same file `probe-edge` p99 next to the verdict as the "client path" baseline (Cloudflare edge answer without the origin), so a reader sees how much of a miss is the client network; this is information only, the verdict does not subtract it.
Run `scripts\pnpm.cmd typecheck` and `scripts\pnpm.cmd -r lint` at the repo root, COMMIT and report the commit. Edit files only with Edit and Write.
