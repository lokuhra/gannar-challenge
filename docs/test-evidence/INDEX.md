# Test evidence index

`docs/test-evidence/` holds more than 2,500 saved files, written by `scripts/evidence.ts`. Failed and red runs are kept next to the green ones on purpose (`-FAIL` in the name is a non-zero exit). This page picks the few files that matter for each part of the rubric. Each line says what the run proves and whether it passed. Failures that were not fixed, or that taught something, are marked **FAIL**.

How to read a name: `<UTC stamp>-<task>-<name>-<pass|FAIL>.txt`. A `red` run is the test written first and failing against the naive code, on purpose (conventions/13).

## Money consistency under load and crashes

| Run | What it proves | Result |
|---|---|---|
| [`T15-crash-mid-batch-pass`](20261218T1115-T15-crash-mid-batch-pass.txt) | 20,000 settles and 6,000 late debits with the 3 API replicas and Postgres SIGKILLed: 0 lost, 0 duplicated, 0 of 4,000 wallets differ | pass |
| [`T15-crash-mid-batch-red-FAIL`](20261218T1113-T15-crash-mid-batch-red-FAIL.txt) | The same crash run against a naive settle pays 613 bets twice and leaves 582 wallets wrong, so the test can fail | FAIL (on purpose) |
| [`T06-idempotency-pass`](20261218T0218-T06-idempotency-pass.txt) | 100 concurrent identical reserves charge once; replays also after an API restart | pass |
| [`T11-concurrency-pass`](20261218T1013-T11-concurrency-pass.txt) | Concurrent reserves never overspend a wallet or exceed an event liability cap, not by one cent | pass |
| [`T17-kill-replica-pass`](20261218T1244-T17-kill-replica-pass.md) | Each replica killed under k6 load: money exact, reconciliation clean | pass |
| [`T58-crash-mid-batch-pass`](20261219T0244-T58-crash-mid-batch-pass.txt) | The crash run repeated after the later changes to the money path | pass |
| [`T61-prod-reconciliation-pass`](20261219T0538-T61-prod-reconciliation-pass.txt) | Production reconciliation after the public-URL load run: clean | pass |
| [`T93-review-traffic-public-pass`](20261219T1256-T93-review-traffic-public-pass.txt) | Production, commit `935299a`: 13 of 13 provider scenarios (retries, conflicts, settle before debit, parked, burst, rules, bad input, 1,300-request load with every final balance checked, reconciliation) | pass (red first: [`T93-traffic-tool-red-FAIL`](20261219T1241-T93-traffic-tool-red-FAIL.txt); against a local stack: [real API](20261219T1250-T93-traffic-tool-real-api-pass.txt), [guide commands](20261219T1250-T93-walkthrough-real-api-pass.txt)) |

**Honest failure, T58 (target not met).** The acceptance was 1,000 req/s with one replica down, 0 failed requests and reserve p99 below 300 ms. It was not met in every run, and the task stays open (D147). Money stayed exact in every run, only latency and 503s under load shedding missed. The latest two runs ([quiet PC](20261220T0243-T127-clean-chaos-all-pass.txt), [after a Docker restart](20261220T0037-T125-chaos-after-docker-restart-pass.txt)) met it, and the task stays open; the one before them ([T125](20261219T2326-T125-chaos-all-FAIL.txt)) missed it again in `replica-down`. Two earlier chaos runs met it at the offered rate ([first](20261219T1150-T60-chaos-all-pass.txt), [second](20261219T1158-T60-chaos-all-2-pass.txt)); `restart-stack` in them kept the money intact and crossed the k6 thresholds while PostgreSQL was down. The runs below are the earlier misses.

- [`T58-kill-replica-1000-baseline-FAIL`](20261219T0119-T58-kill-replica-1000-baseline-FAIL.txt): the baseline that missed the target.
- [`T58-ab-kill-replica-shed100-1-FAIL`](20261219T0229-T58-ab-kill-replica-shed100-1-FAIL.txt) and [`shed300-1-FAIL`](20261219T0231-T58-ab-kill-replica-shed300-1-FAIL.txt): A/B of the shed queue (100 vs 300); 14.5% and 8.9% failed requests in the first pair.
- [`T58-warmwal-3-kill-replica-FAIL`](20261219T0222-T58-warmwal-3-kill-replica-FAIL.txt): a kept, warmed stack made the tail worse: dropped iterations, debit p99 and server errors thresholds failed (D147 lists about 1.1 s p99 in these runs).
- [`T58-ab-kill-replica-shed300-3-pass`](20261219T0240-T58-ab-kill-replica-shed300-3-pass.txt): one pair did pass, which is why the result is "not met in every run", not "never met". The reading of all runs is in `docs/decisions.md` D147.

## Risk rules, levels and decisions

| Run | What it proves | Result |
|---|---|---|
| [`T10-risk-red-FAIL`](20261218T0923-T10-risk-red-FAIL.txt) | 34 failing assertions first: each risk signal does not yet flag its profile | FAIL (red, on purpose) |
| [`T10-risk-pass`](20261218T0932-T10-risk-pass.txt) | Each signal flags its simulator profile and a casual player stays LOW | pass |
| [`T09-rules-pass`](20261218T0801-T09-rules-pass.txt) | Rule sets are versioned and audited, stale `baseVersion` is `409`, of 12 concurrent publishes one wins | pass |
| [`T73-casual-false-positives-pass`](20261219T0509-T73-casual-false-positives-pass.txt) | Casual players are not flagged after the simulator started drawing results from the odds (D153) | pass (red: [`...-FAIL`](20261219T0504-T73-casual-false-positives-red-FAIL.txt)) |
| [`T74-bot-high-pass`](20261219T0515-T74-bot-high-pass.txt) | The bot profile stays HIGH (D154) | pass (red: [`...-FAIL`](20261219T0511-T74-bot-high-red-FAIL.txt)) |
| [`T117-risk-analysis-pass`](20261219T2120-T117-risk-analysis-pass.txt) | Detection and false positives over 200 seeds of simulated players: 19% of casual and 87% of high rollers reach MEDIUM in 15 minutes ([reading](../risk-justification.md); first script: [`...-FAIL`](20261219T2116-T117-risk-analysis-FAIL.txt)) | pass |
| [`T40a-risk-retry-pass`](20261218T1359-T40a-risk-retry-pass.txt) | A failed risk evaluation is retried and the decision is not lost | pass (red: [`...-FAIL`](20261218T1359-T40a-risk-retry-red-FAIL.txt)) |

## Performance

| Run | What it proves | Result |
|---|---|---|
| [`T176-remote-1000-1`](20261221T0351-T176-remote-1000-1-pass.txt), [`3`](20261221T0403-T176-remote-1000-3-pass.txt), [`5`](20261221T0414-T176-remote-1000-5-pass.txt) | k6 on a second machine, 1,000 req/s for 5 min, three times (D188) | pass (3 of 3) |
| [`T176-remote-1200-2`](20261221T0357-T176-remote-1200-2-FAIL.txt), [`4`](20261221T0408-T176-remote-1200-4-FAIL.txt), [`6`](20261221T0419-T176-remote-1200-6-FAIL.txt) | Same, 1,200 req/s: dropped iterations; the last one also reserve p99 and errors; money clean | **FAIL** (all three) |
| [`T173-ab1000-main-1`](20261221T0255-T173-ab1000-main-1-FAIL.txt), [`cand-2`](20261221T0301-T173-ab1000-cand-2-pass.txt) | Interleaved pairs at 1,000 req/s: previous code 1 of 3, with warm-up 3 of 3 (D186; files `*-T173-ab1000-*`) | mixed |
| [`T172-official-1000-5m-1`](20261221T0227-T172-official-1000-5m-1-FAIL.txt), [`2`](20261221T0233-T172-official-1000-5m-2-pass.txt), [`3`](20261221T0238-T172-official-1000-5m-3-pass.txt) | Before the warm-up change: 2 of 3 pass at 1,000 req/s (D184) | 2 of 3 pass |
| [`T150-suite-1000-FAIL`](20261220T1939-T150-suite-1000-FAIL.txt) | Latest full suite (2026-12-20), quiet PC: `reserve-1000rps` passes (p99 90.8 ms) and three more; `hot-event` fails only on dropped iterations (123, limit 60); money clean | **FAIL** |
| [`T150-official-1200-a`](20261220T1924-T150-official-1200-a-FAIL.txt), [`b`](20261220T1930-T150-official-1200-b-pass.txt) | Code of 2026-12-20, 1,200 req/s for 5 min, twice: one fails reserve p99 (307.1 ms) and dropped iterations with no server error, one passes (p99 89.9 ms); money clean | 1 of 2 pass |
| [`T150-chaos-pass`](20261220T1946-T150-chaos-pass.txt), [`crash`](20261220T1949-T150-crash-pass.txt), [`smoke-prod`](20261220T1947-T150-smoke-prod-pass.txt) | Code of 2026-12-20: `kill-replica`, `replica-down`, `restart-stack` and the 20,000-result crash run lose and duplicate nothing; production compose smoke | pass (T58 stays open) |
| [`T147-ab-base-1`](20261220T1651-T147-ab-base-1-FAIL.txt), [`t147-2`](20261220T1654-T147-ab-t147-2-FAIL.txt), [`base-3`](20261220T1657-T147-ab-base-3-FAIL.txt), [`t147-4`](20261220T1700-T147-ab-t147-4-FAIL.txt) | 1,500 req/s, 2 min, current risk update against the T147 experiment (not in main, D180); before the decision counter (D179). See also D176, D177 | **FAIL** (all four) |
| [`T143-quiet-suite-FAIL`](20261220T1322-T143-quiet-suite-FAIL.txt) | Earlier commit, quiet PC: `reserve-1000rps` passes (p99 46.6 ms) and three more; `hot-event` fails only on dropped iterations (142, limit 60); money clean | **FAIL** |
| [`T143-official-1200-pass`](20261220T1327-T143-official-1200-pass.txt) | Earlier commit: 1,200 req/s for 5 min, all thresholds pass (p99 92.8 ms), money clean | pass |
| [`T143-chaos-final-pass`](20261220T1334-T143-chaos-final-pass.txt) | `kill-replica`, `replica-down`, `restart-stack` on an earlier commit: nothing lost or duplicated | pass (T58 stays open) |
| [`T143-stalls-1000`](20261220T1303-T143-stalls-1000-pass.txt), [`1500`](20261220T1306-T143-stalls-1500-FAIL.txt), [`1200`](20261220T1312-T143-stalls-1200-FAIL.txt), [`top-statements`](20261220T1309-T143-top-statements-1500-FAIL.txt) | Diagnosis per second: no slow second at 1,000; 1,500 fails; a 2-minute 1,200 run crossed only dropped iterations; no reconciliation in these | 1 of 4 runs pass |
| [`T127-clean-k6-all-1-FAIL`](20261220T0228-T127-clean-k6-all-1-FAIL.txt) | Earlier the same day, quiet PC: `reserve-1000rps` fails (p99 319.2 ms, drops), the other four pass; money clean | **FAIL** |
| [`T127-clean-k6-all-2-FAIL`](20261220T0237-T127-clean-k6-all-2-FAIL.txt) | Same code again: `hot-event` fails (p99 671.6 ms, drops), the other four pass, so T127 is not proven to fix it; money clean | **FAIL** |
| [`T127-clean-chaos-all-pass`](20261220T0243-T127-clean-chaos-all-pass.txt) | Chaos on the quiet PC: nothing lost or duplicated | pass (T58 stays open) |
| [`T128-clean-rate-steps`](20261220T0249-T128-clean-rate-steps-pass.txt) | 1,100 req/s for 5 min: p99 339.3 ms and drops; money clean (the file says `pass` because the script exited 0) | **thresholds failed** |
| [`T128-bosgame-rate-idle`](20261220T0311-T128-bosgame-rate-idle-pass.txt) | Demo host (4 cores, k6 on it): 200 req/s passes (p99 10.3 ms), 300 fails (p99 320.4 ms); money clean | 200 pass, 300 **failed** |
| [`T128-bosgame-timeline-300-FAIL`](20261220T0314-T128-bosgame-timeline-300-FAIL.txt) | Demo host, 300 req/s per second: p99 met, 70 iterations dropped in two stalls | **FAIL** |
| [`T128-bosgame-rate-capacity`](20261220T0305-T128-bosgame-rate-capacity-pass.txt) | Demo host, 300 req/s started while still loaded: p99 3,728 ms; money clean | **thresholds failed** |
| [`T128-bosgame-k6-all-FAIL`](20261220T0257-T128-bosgame-k6-all-FAIL.txt), [1,100](20261220T0302-T128-bosgame-rate-steps-pass.txt) | Demo host, 1,000 and 1,100 req/s: not held, 5xx; the runner stopped on a file permission error, so **no reconciliation** | **FAIL** |
| [`T125-k6-all-clean-machine-FAIL`](20261220T0046-T125-k6-all-clean-machine-FAIL.txt) | Earlier suite (`db353d0`) at full rate in one go, after a Docker restart: four of five pass; `hot-event` right after `reserve-1000rps` fails (p99 1,675 ms, 621 `503`, 1,051 dropped; its predecessor's holds were expiring, D158); money clean | **FAIL** |
| [`T125-reserve-after-docker-restart-pass`](20261220T0029-T125-reserve-after-docker-restart-pass.txt) | `reserve-1000rps` alone, full rate, after the restart | pass (one run) |
| [`T125-hot-event-after-docker-restart-pass`](20261220T0030-T125-hot-event-after-docker-restart-pass.txt) | `hot-event` alone after the restart: p99 131.5 ms, 38 dropped ([report](20261220T0029-T16-hot-event.md)) | pass (one run) |
| [`T125-chaos-after-docker-restart-pass`](20261220T0037-T125-chaos-after-docker-restart-pass.txt) | `kill-replica`, `replica-down`, `restart-stack`: nothing lost or duplicated | pass (one run; T58 stays open) |
| [`T125-reserve-apps-closed-FAIL`](20261220T0016-T125-reserve-apps-closed-FAIL.txt) | Before the restart, desktop apps closed: p99 met, 425 dropped against 300 | **FAIL** |
| [`T125-reserve-idle-machine-FAIL`](20261219T2359-T125-reserve-idle-machine-FAIL.txt) | Before that, machine loaded: p99 and dropped iterations | **FAIL** |
| [`T125-k6-all-full-rate-FAIL`](20261219T2255-T125-k6-all-full-rate-FAIL.txt) | First full-rate suite on `db353d0` (`db353d0`, K = 8): `same-player-burst`, `retry-storm`, `settle-storm` pass; `reserve-1000rps` fails (p99 467.8 ms, 338 `503`), `hot-event` drops 94 iterations | **FAIL** |
| [`T125-hot-event-k8-3runs-FAIL`](20261219T2346-T125-hot-event-k8-3runs-FAIL.txt) | Three fresh-stack `hot-event` runs: 1,980 / 173 / 127 dropped, p99 1,529 / 272 / 256 ms; money clean | **FAIL** |
| [`T125-ab-reserve`](20261219T2319-T125-ab-reserve-935299a-vs-db353d0-pass.txt) | Old and new image alternating, 170 s each: the old one fails 2 of 2, the new one 1 of 2, so the stalls are not a regression found (file says `pass` because the script exited 0; [scripts](20261219T2350-T125-diagnostic-scripts.md)) | 1 of 4 runs pass |
| [`T125-disk-vs-tmpfs`](20261219T2342-T125-disk-vs-tmpfs-pass.txt) | Stalls also with PostgreSQL in RAM; slow seconds show high CPU pressure in the Docker VM (D167) | 2 of 4 runs pass |
| [`T125-chaos-all-FAIL`](20261219T2326-T125-chaos-all-FAIL.txt) | Chaos before the restart: `kill-replica` passes, `replica-down` fails (96.8% success, p99 1,614 ms), money exact in all three | **FAIL** |
| [`T125-crash-mid-batch-pass`](20261219T2328-T125-crash-mid-batch-pass.txt) | Latest crash test: 20,000 settles and 6,000 late debits, nothing lost or duplicated | pass |
| [`T60-k6-all-full-rate-FAIL`](20261219T1143-T60-k6-all-full-rate-FAIL.txt) | Earlier suite (`935299a`): `reserve-1000rps` (p99 97.6 ms) and three more pass; `hot-event` fails with K = 1, not the production setting | **FAIL** |
| [`T60-k6-hot-event-k8-FAIL`](20261219T1151-T60-k6-hot-event-k8-FAIL.txt) | `hot-event` with K = 8 as in production: p99 162 ms and no errors, but `dropped_iterations` fails on this machine, so T60 is not fully met | **FAIL** |
| [`T60-chaos-all-pass`](20261219T1150-T60-chaos-all-pass.txt), [`-2`](20261219T1158-T60-chaos-all-2-pass.txt) | `kill-replica` and `replica-down` pass twice in a row (100% success, p99 under 300 ms); money intact in `restart-stack` | pass |
| [`T16-k6-final-pass`](20261218T1500-T16-k6-final-pass.txt) | Earlier complete pass of the four scenarios of that date at full rate, `double_applied == 0` | pass |
| [`T58-k6-reserve-30pct-auth-pass`](20261219T0257-T58-k6-reserve-30pct-auth-pass.txt) | Latest mixed run at 30% of the rate (300 req/s, 5 min) before later changes | pass |
| [`T60prep-main-53fb986-k6-30pct-pass`](20261219T0533-T60prep-main-53fb986-k6-30pct-pass.txt) | The same run on the commit prepared for the public deploy | pass |
| [`T41-public-latency-final-pass`](20261218T1653-T41-public-latency-final-pass.txt) | First public-URL latency, only 76 samples per route (its p99 is the slowest request) | pass, weak sample |
| [`T59-latency-public-before-FAIL`](20261219T0518-T59-latency-public-before-FAIL.txt) | 600 s at about 4 req/s through the public URL: wallet p99 329 ms, above 300. The probe opened a new connection on every wallet request, so the tail was connection time | **FAIL** |
| [`T75-latency-probe-green-pass`](20261219T0521-T75-latency-probe-green-pass.txt) | The probe now separates new-connection cost from origin time and places real bets | pass |
| [`T59-latency-public-after-probe-fix-FAIL`](20261219T0601-T59-latency-public-after-probe-fix-FAIL.txt) | 600 s from the owner's PC: bet p99 305 ms; settle not measured (every bet refused, `EVENT_CLOSED`) | **FAIL** |
| [`T59-latency-public-from-bosgame-pass`](20261219T0627-T59-latency-public-from-bosgame-pass.txt) | 600 s from the server through Cloudflare: bet p99 77 ms, wallet 63 ms, settle 39 ms (only 5 samples) | pass, thin settle sample |
| [`T61-provider-load-public-100rps-pass`](20261219T1336-T61-provider-load-public-100rps-pass.txt) | Provider API through Cloudflare and the tunnel, about 100 req/s for 180 s: 19,500 requests, p99 140 ms, no 5xx, reconciliation clean. Source shares the server's public IP, no saturation point found, not 1,000 req/s (T61 stays open) | pass |
| [`T92-burst-head-t60-order-pass`](20261219T1235-T92-burst-head-t60-order-pass.txt), [`earlier commit`](20261219T1236-T92-burst-f63a14c-fresh-pass.txt) | `same-player-burst` p99 of 1.6 s in one run was not reproduced: 16 runs gave 132-662 ms, 7 on the earlier commit 149-403 ms; no regression, cause unknown | pass |

**Honest failure, T59.** The first public run missed p99 < 300 ms on the wallet route. The cause was how the probe measured (a new TLS connection per request), not the origin: the Server-Timing split in the same file shows origin time of a few milliseconds. The probe was fixed (T75), not the threshold. After the fix the run from the server passes and the run from the owner's PC misses by 5 ms on the bet route, so the target is shown for the service and tunnel, not for every visitor's network.

**Honest failure, T61.** The first public-URL load run from the owner PC failed `unexpected_errors`: [`T61-public-load-from-owner-pc-FAIL`](20261219T0522-T61-public-load-from-owner-pc-FAIL.txt). The cause was the k6 script, not the product: k6 empties the cookie jar at the start of every iteration while the script remembered it was signed in, so every second iteration got `401` (D155). The script was fixed and the rerun passed: [`T61-public-load-from-owner-pc-2-pass`](20261219T0537-T61-public-load-from-owner-pc-2-pass.txt), summary in [`T61-public-load.md`](20261219T0534-T61-public-load.md).

## Security

| Run | What it proves | Result |
|---|---|---|
| [`T55-api-auth-green-pass`](20261218T2122-T55-api-auth-green-pass.txt) | Operator and player authentication on the API | pass (red: [`...-FAIL`](20261218T2120-T55-api-auth-red-FAIL.txt)) |
| [`T12-roles-naive-red-FAIL`](20261218T0954-T12-roles-naive-red-FAIL.txt) | Naive role handling fails 3 of 33 access tests, so the role test can fail | FAIL (on purpose) |
| [`T66-backoffice-role-green-pass`](20261218T2222-T66-backoffice-role-green-pass.txt) | The back-office role permissions in the API and UI | pass |
| [`T40a-login-limit-pg-pass`](20261218T1435-T40a-login-limit-pg-pass.txt) | Login attempts are limited in PostgreSQL, shared by every replica | pass |
| [`T40-login-burst-red-FAIL`](20261219T0303-T40-login-burst-red-FAIL.txt) | 20 parallel wrong passwords were all verified against a limit of 5; fixed by counting before verifying (D149) | FAIL (red, then fixed) |
| [`T40a-app-role-pass`](20261218T1436-T40a-app-role-pass.txt) | The API connects with the restricted database role (test of the app role) | pass (red: [`...-FAIL`](20261218T1436-T40a-app-role-red-FAIL.txt)) |
| [`review-83900ef-prod-upgrade-data-pass`](20261219T0451-review-83900ef-prod-upgrade-data-pass.txt) | After an independent review: the migrations upgrade a database that holds data | pass (first run: [`...-FAIL`](20261219T0451-review-83900ef-prod-upgrade-data-FAIL.txt)) |

| Run | What it proves | Result |
|---|---|---|
| [`T116-public-surface-pass`](20261219T2108-T116-public-surface-pass.txt) | Unstorable text is a `400`, one readiness probe at a time (D164) | pass (red: [`...-FAIL`](20261219T2107-T116-public-surface-red-FAIL.txt)) |
| [`T116-audit-all-pass`](20261219T2107-T116-audit-all-pass.txt), [`prod`](20261219T2107-T116-audit-prod-pass.txt) | No known dependency vulnerability on 2026-12-19 | pass |

Review texts: [`docs/security-review.md`](../security-review.md), [`docs/diff-review-83900ef-main.md`](../diff-review-83900ef-main.md), [`docs/review-T67-record.md`](../review-T67-record.md), threat model in [`docs/threat-model.md`](../threat-model.md).

## Front, simulator and back office

| Run | What it proves | Result |
|---|---|---|
| [`T24-player-front-pass`](20261218T0119-T24-player-front-pass.txt) | Player front: component and page tests | pass |
| [`T25-simulator-pass`](20261218T0131-T25-simulator-pass.txt) | The activity simulator and its profiles (chaos red: [`T25-chaos-naive-red-FAIL`](20261218T0129-T25-chaos-naive-red-FAIL.txt)) | pass |
| [`T26-backoffice-ui-pass`](20261218T0150-T26-backoffice-ui-pass.txt) | Back office: players, rules, decisions, overview | pass |
| [`T64-operations-e2e-pass`](20261219T0006-T64-operations-e2e-pass.txt) | Live operations view end to end in a browser | pass |
| [`T40-e2e-full-run2-pass`](20261219T0349-T40-e2e-full-run2-pass.txt) | Full browser suite, second consecutive run | pass |
| [`F1-N1-T40-merged-main-web-e2e-pass`](20261219T0441-F1-N1-T40-merged-main-web-e2e-pass.txt) | Browser suite on the merged main (earlier merge runs failed on time-dependent matches: [`...-FAIL`](20261219T0434-F1-N1-T40-merged-main-web-e2e-FAIL.txt)) | pass |

## Deploy

| Run | What it proves | Result |
|---|---|---|
| [`T19-prod-compose-pass`](20261218T1107-T19-prod-compose-pass.txt) | The production compose stack starts and answers | pass |
| [`T19-prod-smoke-final-pass`](20261218T1452-T19-prod-smoke-final-pass.txt) | Production compose smoke check | pass |
| [`T41-public-smoke-two-hosts-pass`](20261218T1651-T41-public-smoke-two-hosts-pass.txt) | Both public hosts answer through Cloudflare, tunnel and Caddy | pass |
| [`T59-redeploy-bosgame-85a87d3-pass`](20261219T0507-T59-redeploy-bosgame-85a87d3-pass.txt) | A redeploy to the production host and its public smoke check ([smoke](20261219T0507-T59-public-smoke-85a87d3-pass.txt)) | pass |
| [`T60prep-redeploy-bosgame-935299a-pass`](20261219T1133-T60prep-redeploy-bosgame-935299a-pass.txt) | The deploy of `935299a` and its [public smoke](20261219T1134-T60prep-public-smoke-935299a-pass.txt) | pass |
| [`T102-redeploy-bosgame-4dac5b4-pass`](20261219T1853-T102-redeploy-bosgame-4dac5b4-pass.txt) | The deploy running on 2026-12-19 (`4dac5b4`), then [provider traffic 13/13](20261219T1855-T102-review-traffic-4dac5b4-pass.txt) | pass |
| [`T116-full-pass`](20261219T2112-T116-full-pass.txt) | Latest full run: 1,536 tests, typecheck, lint (before the merge with T111) | pass |
| [`T113-full-tests-FAIL`](20261219T2050-T113-full-tests-FAIL.txt) | An earlier full run on a busy day: the web `real-api` test file failed to load; the next run passed ([`tests`](20261219T2052-T113-full-tests-pass.txt), [`static`](20261219T2053-T113-full-static-pass.txt)) | **FAIL** |
| [`T116-quality-gate-pass`](20261219T2112-T116-quality-gate-pass.txt) | Latest saved quality gates (react-doctor, nestjs-doctor) | pass |
| [`T111-e2e-final-pass`](20261219T2121-T111-e2e-final-pass.txt) | Latest full browser suite: 128 passed (local stack) | pass |
| [`T111-e2e-full-FAIL`](20261219T2107-T111-e2e-full-FAIL.txt), [`on the new schedule`](20261219T2046-T111-e2e-on-new-schedule-FAIL.txt) | The runs before it, one failure each: a picked match kicked off; the test of the tall side menu was wrong (D945) | **FAIL** |
| [`T61-public-plan-pass`](20261219T0408-T61-public-plan-pass.txt) | The public load plan tests | pass |
| [`T61-prod-reconciliation-pass`](20261219T0538-T61-prod-reconciliation-pass.txt) | Production money reconciles after the public run | pass |
