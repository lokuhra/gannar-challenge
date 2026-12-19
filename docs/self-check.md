# Self-check against the brief (T45, T94; audited again 2026-12-19 by T114)

Written as a strict reviewer who wants to fail us. It reads the brief requirement by requirement against the code of `2ca5223` and the saved runs. It ran no benchmark, k6, chaos, crash or browser test. The public URL answered `/health` with commit `4dac5b4` during this audit.

**Status:** `met` = delivered and backed by a file or saved run. `partial` = delivered with a named hole. `missing` = not delivered.

## Verdict

- **Today the delivery cannot be reviewed:** there is no public repository (`git remote -v` is empty) and no video. Both are required deliverables and owner actions.
- Once published and recorded, the estimate is **80/100** (pass mark 70). It is the author's side grading itself, so treat it as optimistic.
- No path to a duplicated charge, a negative balance or a broken hard limit was found in the saved runs.

## Requirement by requirement

| # | Requirement of the brief | Status | Proof | What is missing or weak |
|---:|---|---|---|---|
| 1 | Decide in real time whether to accept a bet; own risk model: signals, levels, reject conditions and why | met | [spec 002](../specs/002-risk-model.md), README "Risk model", [`T10`](test-evidence/20261218T0932-T10-risk-pass.txt) | One-line reason per threshold, no real data, no expected-loss figure; 1 of 6 casual simulated players reaches MEDIUM ([hits](risk-signal-hits.md)) |
| 2 | Operator changes limits without deploy | met | `apps/api/test/rules/runtime-rules.test.ts`, [`T09`](test-evidence/20261218T0801-T09-rules-pass.txt) | With K = 8 the event cap cannot be lowered at runtime (D142, D151) |
| 3 | Operator queries decisions and change history | met | `apps/web/e2e/rules-edit.spec.ts`, `apps/api/test/observability/explain.test.ts` | |
| 4 | Concurrency above 1,000 req/s, several of one player in the same millisecond | partial | [`reserve-1000rps`](test-evidence/20261219T1134-T16-reserve-1000rps.md), [`T11`](test-evidence/20261218T1013-T11-concurrency-pass.txt) | Proven at 1,000 req/s on the local stack only, not above it; `hot-event` drops iterations |
| 5 | Retries after 2 s, after a response, after a restart | met | [`T06`](test-evidence/20261218T0218-T06-idempotency-pass.txt), [public traffic 13/13](test-evidence/20261219T1855-T102-review-traffic-4dac5b4-pass.txt) | |
| 6 | 20,000 results a minute, out of order, settle before debit | met | [`T15` crash run](test-evidence/20261218T1115-T15-crash-mid-batch-pass.txt), [`settle-storm`](test-evidence/20261219T1141-T16-settle-storm.md), `apps/api/test/out-of-order/` | |
| 7 | Player front: a match with odds, place bets, reserve, debit and settle | met | `apps/web/e2e/place-bet.spec.ts`, [126 browser tests](test-evidence/20261219T2025-T106-e2e-pass.txt) | Single bets only: the slip accepts one selection, while [spec 004](../specs/004-apps.md) still says "up to 3" |
| 8 | Activity simulator: players, bets, amounts, frequency, results | met | [`T25`](test-evidence/20261218T0131-T25-simulator-pass.txt), `apps/simulator/test/` | |
| 9 | Back office: risk per player, level, signals, requests analysed, decision per bet | met | `apps/web/e2e/backoffice-risk.spec.ts` | |
| 10 | Back office: edit rules and see the change history | met | `apps/web/e2e/rules-edit.spec.ts` | |
| 11 | GANNAR colors, typography and components on front and back office | met | [design tokens](design-tokens.md), `packages/ui/test/tokens.test.ts`, screenshots in `test-evidence/T106-screens/` | es/pt not reviewed by a native speaker |
| 12 | Node.js with TypeScript, PostgreSQL, React or Next.js | met | `apps/`, `infra/prod/docker-compose.yml` | |
| 13 | Operations `reserve`, `debit`, `settle`, `cancel` | met | [`contracts/openapi.yaml`](../contracts/openapi.yaml), [spec 003](../specs/003-wallet-api.md) | |
| 14 | Rejected bets leave the balance intact | met | `apps/api/test/wallet/rejected-keeps-balance.test.ts` | |
| 15 | Balance >= 0 and risk rules hold under concurrency | met | `apps/api/test/concurrency/`, [naive red](test-evidence/20261218T1011-T11-same-player-naive-red-FAIL.txt) | Level lag (D121), rules up to 5 s stale if `NOTIFY` is lost, `isLive` of foreign events is the provider's word |
| 16 | Retries never duplicate money | met | `apps/api/test/idempotency/` | |
| 17 | Results are kept even if the service fails while processing them | met | [`T15`](test-evidence/20261218T1115-T15-crash-mid-batch-pass.txt), repeated [`T108`](test-evidence/20261219T1951-T108-crash-mid-batch-pass.txt) | Host power loss not tested |
| 18 | p99 < 300 ms at 1,000 req/s | partial | [`reserve-1000rps`](test-evidence/20261219T1134-T16-reserve-1000rps.md): p99 97.6 ms | T60: `hot-event` fails `dropped_iterations` ([run](test-evidence/20261219T1151-T60-k6-hot-event-k8-FAIL.txt)); not shown through the public URL or on AWS; measured on `935299a`, before the live schedule and pricing changes (T107 to T113) |
| 19 | Deployed on a platform | met | `https://gannar.sealwise.org`, [redeploy](test-evidence/20261219T1853-T102-redeploy-bosgame-4dac5b4-pass.txt) | The deployed commit `4dac5b4` is older than the latest code |
| 20 | Keeps answering if an instance falls | partial | [chaos 1](test-evidence/20261219T1150-T60-chaos-all-pass.txt), [chaos 2](test-evidence/20261219T1158-T60-chaos-all-2-pass.txt) | T58 open: not met in every run (D147). One PostgreSQL, one Caddy and one tunnel on the demo host are single points of failure |
| 21 | Logs explain a concrete rejection and where time goes | met | [`T13`](test-evidence/20261218T1035-T13-observability-pass.txt), `explain.test.ts` | |
| 22 | Reviewer traffic against the URL, with restarts | partial | [public traffic](test-evidence/20261219T1855-T102-review-traffic-4dac5b4-pass.txt), [T61 100 req/s](test-evidence/20261219T1336-T61-provider-load-public-100rps-pass.txt) | T61 open: nothing above about 100 req/s through the URL, no source outside the home network. No saved run restarts the public deploy under traffic. A whole restart is visible to clients |
| 23 | Public HTTPS URL with front and back office, up until the review | partial | `scripts/smoke-public.ts`, [public smoke](test-evidence/20261219T1605-T99-public-smoke-b72a181-pass.txt) | Staying up is on the home host; check just before the review. No saved public smoke of `4dac5b4` |
| 24 | Public repository with commit history | missing | none | No remote (T46, owner) |
| 25 | Diagram 1: components, whole bet journey, failures | met | [`diagrams/01-system.md`](diagrams/01-system.md) | One label and its SVG do not mention the single expirer (D159) |
| 26 | Diagram 2: AWS production, services justified | met | [`diagrams/02-aws-production.md`](diagrams/02-aws-production.md) | Not deployed (optional) |
| 27 | README: how to run, rules and levels, decisions, assumptions, AWS cost, what is missing | met | [README](../README.md), [es](../README.es.md), [cost](aws-cost.md) | Long for a reviewer |
| 28 | Load test and results showing which guarantees hold | met | `loadtest/`, [suite](test-evidence/20261219T1143-T60-k6-all-full-rate-FAIL.txt) | The suite as a whole is saved as failed (row 18) |
| 29 | AI.md: tools, prompts, discarded answers, verification | met | [`AI.md`](../AI.md), [`ai-log.md`](ai-log.md) | |
| 30 | Video up to 5 minutes | missing | [script](video-script.md) only | Owner |
| 31 | Unfinished points and assumptions explained in the README | met | README "Known limitations", "Assumptions" | |

## Gaps, ordered by the score they risk

| Order | Gap | Rubric line at risk (points) | Who |
|---:|---|---|---|
| 1 | No public repository and no video (rows 24, 30) | the whole delivery | owner |
| 2 | Deployed commit behind the code (row 19): a reviewer who compares `/health` with `git log` will not find ten matches, more goals or the new header. Redeploy, then smoke and review traffic, and record the video after it | front (10), all claims | supervisor, with the owner's OK |
| 3 | `hot-event` (T60) and no full-rate measurement on the current code (rows 4, 18) | performance (15) | lane A, quiet machine |
| 4 | T58: one replica down not reliable; single database (row 20) | performance (15), infrastructure (15), consistency under crashes (25) | lane A |
| 5 | T61: no load from outside the home network, no saturation point, no restart of the public deploy under traffic (row 22) | performance (15), consistency (25) | owner + supervisor |
| 6 | No GitHub Actions run until the repository exists (CI workflow present) | code quality (5) | owner |
| 7 | Spec 004 says the slip takes up to 3 selections; the front places singles only (row 7) | judgement (10), small | supervisor: change the spec or the slip |
| 8 | Quality gates not saved after T113; public smoke not saved for `4dac5b4` | code quality (5), small | supervisor |
| 9 | Diagram 1 job label and its SVG (row 25) | infrastructure (15), very small | lane B |

## Automatic-fail rules

| Rule | Found a path? | Evidence |
|---|---|---|
| Duplicated charge | None found | Unique `(operation, reserveId)` claimed first, write-once answer, bet state machine under locks: [`T06`](test-evidence/20261218T0218-T06-idempotency-pass.txt), [crash run](test-evidence/20261219T1951-T108-crash-mid-batch-pass.txt) |
| Negative balance | None found | `CHECK` constraints and `FOR UPDATE` on the wallet; [`T11` naive red](test-evidence/20261218T1011-T11-same-player-naive-red-FAIL.txt) shows the test can fail |
| Broken hard limit | None found | Limits evaluated inside `wallet_reserve` under the wallet lock: [`T11`](test-evidence/20261218T1013-T11-concurrency-pass.txt). The three arguable points of row 15 |

## Rubric

Scores assume the repository is public and the video is delivered. The web screens were not inspected visually in this audit.

| Line | Score |
|---|---:|
| Money consistency (25) | 22 |
| Risk detection, rules, levels (20) | 16 |
| Infrastructure and diagrams (15) | 12 |
| Measured performance (15) | 11 |
| Front, simulator, back office (10) | 7 |
| Judgement, decisions, AI use (10) | 8 |
| Code quality and tests (5) | 4 |
| **Total** | **80** |
