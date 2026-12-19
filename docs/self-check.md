# Self-check against the brief (T45, refreshed 2026-12-19 by T94)

Written as a reviewer who wants to fail us, against `main` (`85dcd7f`). The public demo answers commit `b72a181` on `/health` (deployed after this review: the hold-expiry change of D159 and D160, with public smoke and the traffic tool passing). This refresh ran no stack, k6, chaos or test suite: it reads saved runs. The first version of this file was written on an older deploy; what it found is in "Findings".

**Not looked at in this refresh:** the code, the web screens (no visual check) and the diagrams. Scores for those rest on saved evidence.

## Verdict

- **Today the delivery cannot be reviewed.** There is no public repository (`git remote -v` is empty, T46) and no video (`docs/video-script.md` and a local rehearsal only). Both are required deliverables and both are the owner's actions.
- Once published and recorded, the estimate is **80/100** (pass mark 70). It is the author's side grading itself, so treat it as optimistic.

## Automatic-fail rules

| Rule | Found a path? | Evidence | What is missing or weak |
|---|---|---|---|
| Duplicated charge | None found | Unique `(operation, reserveId)` claimed first, write-once answer, bet state machine under the wallet and bet locks. [`T06`](test-evidence/20261218T0218-T06-idempotency-pass.txt), [`T58` crash run](test-evidence/20261219T0244-T58-crash-mid-batch-pass.txt), [production traffic 13/13](test-evidence/20261219T1256-T93-review-traffic-public-pass.txt) | Nothing known |
| Negative balance | None found | `CHECK (balance >= 0)`, `CHECK (held <= balance)`, `FOR UPDATE` on the wallet; [`T11` naive red](test-evidence/20261218T1011-T11-same-player-naive-red-FAIL.txt) shows the test can fail | Nothing known |
| Broken risk rule (hard limits) | None found | Limits evaluated in `wallet_reserve` under the wallet lock; event rows locked and capped per shard; [`T11`](test-evidence/20261218T1013-T11-concurrency-pass.txt) | Three things a reviewer could argue (below) |

Arguable points, none of them a hard limit passed by one cent:

1. **Level lag.** The score is applied after the money commit, so a burst that should escalate a player is decided at the old level, bounded by the old level's velocity cap (D121).
2. **Rule cache.** If `NOTIFY` is lost, a replica applies the previous rule version for up to 5 s after a limit is tightened. The decision records the version used.
3. **`isLive` of foreign events is the provider's word.** A request that says `false` gets the pre-match maximum stake (500 instead of 250). Only our own demo matches are checked.

## Findings of the earlier check, and what became of them

| Finding | State |
|---|---|
| F1. The hourly demo reset could not restore the rules with K = 8 | Fixed (D151) and deployed; the hourly job itself has not been observed live |
| F2. The web player could place the same bet twice after a lost answer | Fixed (D930) and deployed |
| F3. A refused result was not kept | Fixed (D150): kept in `dead_letters`, deployed |
| Low security findings S2, S5-S9 | S2, S5, S6, S7, S8 fixed; S9 partly (dumps private, not encrypted); S3, S4 accepted ([`security-review.md`](security-review.md)) |
| Still open | The company's PDF brief is tracked in git and would become public with the repository (owner decision). The provider key must be in the delivery message |

## Rubric

Scores assume the repository is public and the video is delivered.

| Line | Score | Met | Partly met or missing | Evidence |
|---|---:|---|---|---|
| Money consistency (25) | **22** | Idempotency, out-of-order, crash with 20,000 results, reconciliation, production traffic | One PostgreSQL node; a whole restart is visible to clients; k6 players are not checked against a provider expectation | [`T15` crash](test-evidence/20261218T1115-T15-crash-mid-batch-pass.txt), [`T93` production](test-evidence/20261219T1256-T93-review-traffic-public-pass.txt) |
| Risk (20) | **16** | Hard limits, seven signals, levels, runtime rules with audit, override | Thresholds have a one-line reason each and no real data; no expected-loss figure; tuned only against our simulator (1 of 6 casual players reaches MEDIUM) | [spec 002](../specs/002-risk-model.md), [signal hits](risk-signal-hits.md), [`T10`](test-evidence/20261218T0932-T10-risk-pass.txt) |
| Infrastructure and diagrams (15) | **12** | Both diagrams, AWS cost, production compose deployed | AWS not deployed (optional); the demo is one host with one database | [diagram 1](diagrams/01-system.md), [diagram 2](diagrams/02-aws-production.md), [cost](aws-cost.md) |
| Measured performance (15) | **11** | On `935299a`: `reserve-1000rps` p99 97.6 ms at 995 req/s, `same-player-burst`, `retry-storm`, `settle-storm` pass; public latency passes from the server | `hot-event` drops iterations; replica-down not reliable; public bet p99 305 ms from the owner's PC; settle sample of 5; load generator on the same machine | [full rate](test-evidence/20261219T1134-T16-reserve-1000rps.md), [suite FAIL](test-evidence/20261219T1143-T60-k6-all-full-rate-FAIL.txt), [public](test-evidence/20261219T0627-T59-latency-public-from-bosgame-pass.txt) |
| Front, simulator, back office (10) | **7** | Sportsbook front, live matches, back office, simulator, en/es/pt, 90 browser tests with axe | Not inspected visually in this check; es/pt not reviewed by a native speaker; browser tests run locally only | [e2e](test-evidence/20261219T0650-T60prep-main-final-web-e2e-pass.txt) |
| Judgement, decisions, AI use (10) | **8** | Numbered decisions with discarded options, `AI.md`, per-task log, reviews | README is long for a reviewer; `AI.md` has figures from before the last tasks | [`decisions.md`](decisions.md), [`AI.md`](../AI.md), [`ai-log.md`](ai-log.md) |
| Code quality and tests (5) | **4** | 1,478 tests, typecheck, lint, react-doctor and nestjs-doctor on merged `main` | CI has never run (no remote) | [`T93` verify](test-evidence/20261219T1255-T93-merged-main-verify-pass.txt) |
| **Total** | **80** | | | |

## Stated facts on the open tasks

- **T58 (1,000 req/s with one replica down): not met reliably.** The two latest chaos runs passed ([1](test-evidence/20261219T1150-T60-chaos-all-pass.txt), [2](test-evidence/20261219T1158-T60-chaos-all-2-pass.txt)); earlier ones passed 3 of 5 and 2 of 6 (D147). Money was exact in every run.
- **T60 (clean full-rate measurement): not met.** Four scenarios pass; `hot-event` with K = 8 passes p99 and errors and fails `dropped_iterations` ([run](test-evidence/20261219T1151-T60-k6-hot-event-k8-FAIL.txt)).
- **T61 (load through the public URL): partly.** One run at 4.3 req/s through the web host from the owner's PC passed ([report](test-evidence/20261219T0534-T61-public-load.md)). The provider API through Cloudflare and the tunnel then held about 100 req/s for 180 s: 19,500 requests, p99 140 ms, no 5xx, reconciliation clean ([run](test-evidence/20261219T1336-T61-provider-load-public-100rps-pass.txt)). Not done: a source outside the home network (that machine shares the server's public IP), ramping until the tunnel or uplink saturates (that point is unknown), and 1,000 req/s through the public URL.

## What is left, by value

| Order | Work | Who | Points at stake |
|---:|---|---|---|
| 1 | Publish the repository (decide about the PDF first), with the provider key in the delivery message | owner + supervisor | all |
| 2 | Record the video | owner | required deliverable |
| 3 | Check just before the review that `/health` and both hosts answer | supervisor | all |
| 4 | T61 and a public latency run from a cloud machine | owner + supervisor | 1-2 |
| 5 | `hot-event` without dropped iterations (T95, in progress when this was written) | lane A | 1 |
| 6 | AWS proof run | owner + lane A | 1-2, costs money |
