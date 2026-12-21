# Self-check against the brief (T45, T94; audited 2026-12-19 by T114, refreshed for T111-T117 by T119)

Written as a strict reviewer who wants to fail us. It reads the brief requirement by requirement against the code and the saved runs. T114 audited `2ca5223`; during that audit the public URL answered `/health` with commit `4dac5b4`. T119 added what T111-T117 changed from their documents and saved runs, and ran nothing.

**Status:** `met` = delivered and backed by a file or saved run. `partial` = delivered with a named hole. `missing` = not delivered.

**Stale statements updated on 2026-12-21 (T185),** against the saved runs up to the redeploy of `85fe4b8`. No status and no score was re-judged.

## Verdict

- **Today the delivery cannot be reviewed:** there is no public repository (`git remote -v` is empty) and no video. Both are required deliverables and owner actions.
- Once published and recorded, the estimate is **84/100** (pass mark 70; re-judged on 2026-12-21 after the second-machine load runs, see the end of this file). It is the author's side grading itself, so treat it as optimistic.
- No path to a duplicated charge, a negative balance or a broken hard limit was found in the saved runs.

## Requirement by requirement

**Deployed-server runs added to the Proof column (T158a).** Only that column changed. Status, "What is missing or weak", the gaps and the scores were not re-judged, and some statements in them are older than these runs. See [deployed verification](deployed-verification.md).

| # | Requirement of the brief | Status | Proof | What is missing or weak |
|---:|---|---|---|---|
| 1 | Decide in real time whether to accept a bet; own risk model: signals, levels, reject conditions and why | met | [spec 002](../specs/002-risk-model.md), README "Risk model", [`T10`](test-evidence/20261218T0932-T10-risk-pass.txt), numbers per threshold in [risk justification](risk-justification.md) ([run](test-evidence/20261219T2120-T117-risk-analysis-pass.txt)) | Simulated players only, no real data, no expected-loss figure (a daily net loss limit per player exists since D171). In 15 simulated minutes 19% of casual players reach MEDIUM (48% in 60, no bet refused for it, D165) and 87% of high rollers (23% of their bets refused because of the level) |
| 2 | Operator changes limits without deploy | met | `apps/api/test/rules/runtime-rules.test.ts`, [`T09`](test-evidence/20261218T0801-T09-rules-pass.txt), [deployed traffic "rules"](test-evidence/20261221T0106-T169-review-traffic-e6ff429-pass.txt), [live floor on the server](test-evidence/20261221T0110-T169-live-floor-on-deployed-pass.txt) | With K = 8 the event cap cannot be lowered at runtime (D142, D151) |
| 3 | Operator queries decisions and change history | met | `apps/web/e2e/rules-edit.spec.ts`, `apps/api/test/observability/explain.test.ts`, [deployed decisions and history](test-evidence/20261221T0108-T169-verify-deployed-e6ff429-pass.txt) | |
| 4 | Concurrency above 1,000 req/s, several of one player in the same millisecond | partial | 1,200 req/s for 5 min: [one run passes](test-evidence/20261220T1930-T150-official-1200-b-pass.txt), [another fails](test-evidence/20261220T1924-T150-official-1200-a-FAIL.txt) p99 and dropped iterations; [`same-player-burst`](test-evidence/20261220T1936-T16-same-player-burst.md), [`T11`](test-evidence/20261218T1013-T11-concurrency-pass.txt) | Above 1,000 req/s is not a sure pass. Service on the developer PC only; with k6 on a second machine 1,000 req/s passes 3 of 3 and 1,200 fails 3 of 3 (D188); [1,500 req/s fails](test-evidence/20261220T1651-T147-ab-base-1-FAIL.txt) (older code) |
| 5 | Retries after 2 s, after a response, after a restart | met | [`T06`](test-evidence/20261218T0218-T06-idempotency-pass.txt), [public traffic 13/13](test-evidence/20261221T0106-T169-review-traffic-e6ff429-pass.txt), [deployed failover with repeated requests](test-evidence/20261221T0037-T159-failover-deployed-run4-pass.txt) | |
| 6 | 20,000 results a minute, out of order, settle before debit | met | [`T15` crash run](test-evidence/20261218T1115-T15-crash-mid-batch-pass.txt), [`settle-storm`](test-evidence/20261219T1141-T16-settle-storm.md), `apps/api/test/out-of-order/` | |
| 7 | Player front: a match with odds, place bets, reserve, debit and settle | met | `apps/web/e2e/place-bet.spec.ts`, [147 browser tests pass, 15 skipped](test-evidence/20261221T1102-T182-e2e-pass.txt), on ten live matches (D945) | Singles and accumulators of up to 3 different matches ([spec 004](../specs/004-apps.md), D949; `apps/web/e2e/slip-combo.spec.ts`); longer accumulators reach the wallet through the provider API and the simulator |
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
| 18 | p99 < 300 ms at 1,000 req/s | partial | With k6 on a second machine, 1,000 req/s 3 of 3 and 1,200 0 of 3 (D188). Quiet developer PC, 2026-12-20: [1,000 req/s](test-evidence/20261220T1930-T16-reserve-1000rps.md) p99 90.8 ms for 5 min, all thresholds pass; at 1,200 req/s [one run passes](test-evidence/20261220T1925-T16-reserve-1000rps.md) and [one fails](test-evidence/20261220T1919-T16-reserve-1000rps.md) (p99 307.1 ms); [demo host](test-evidence/20261220T0257-T128-bosgame-k6-all-FAIL.txt) (older commit): 1,000 req/s not held | No whole suite has passed: [`hot-event` fails](test-evidence/20261220T1935-T16-hot-event.md) on dropped iterations. On the deployed code the demo host sustains only about [200 req/s (failed narrowly on drops)](test-evidence/20261221T1149-T187-bosgame-capacity-lan-200-FAIL.txt); [400 fails](test-evidence/20261221T1152-T187-bosgame-capacity-lan-400-FAIL.txt) (D191). The cause of the earlier stalls is not identified. Earlier failures: [run 1](test-evidence/20261220T0228-T127-clean-k6-all-1-FAIL.txt), [run 2](test-evidence/20261220T0237-T127-clean-k6-all-2-FAIL.txt), [1](test-evidence/20261220T0046-T125-k6-all-clean-machine-FAIL.txt), [2](test-evidence/20261219T2255-T125-k6-all-full-rate-FAIL.txt), D167. Not shown through the public URL or on AWS |
| 19 | Deployed on a platform | met | `https://gannar.sealwise.org`, [redeploy](test-evidence/20261221T1109-T183-redeploy-bosgame-85fe4b8-pass.txt) | The deployed commit is `85fe4b8`; the failover and public load runs were not repeated on it ([deployed verification](deployed-verification.md)) |
| 20 | Keeps answering if an instance falls | partial | [latest chaos](test-evidence/20261220T1946-T150-chaos-pass.txt) and [an earlier one](test-evidence/20261220T0037-T125-chaos-after-docker-restart-pass.txt) (pass), [an earlier one](test-evidence/20261219T2326-T125-chaos-all-FAIL.txt) (`replica-down` fails), [deployed server failover](test-evidence/20261221T0037-T159-failover-deployed-run4-pass.txt) (no cycle lost; outage while all API replicas or PostgreSQL are down) | T58 open on purpose: good latest runs, not met in every run (D147, D167). Not run on the demo host. One PostgreSQL, one Caddy and one tunnel on the demo host are single points of failure |
| 21 | Logs explain a concrete rejection and where time goes | met | [`T13`](test-evidence/20261218T1035-T13-observability-pass.txt), `explain.test.ts`, [on the deployed server](test-evidence/20261221T0108-T169-verify-deployed-e6ff429-pass.txt) | |
| 22 | Reviewer traffic against the URL, with restarts | partial | [public traffic](test-evidence/20261221T0106-T169-review-traffic-e6ff429-pass.txt), [100 req/s for 120 s](test-evidence/20261221T0038-T159-public-load-100rps-120s-pass.txt), [restarts under traffic](test-evidence/20261221T0037-T159-failover-deployed-run4-pass.txt), [T61 100 req/s](test-evidence/20261219T1336-T61-provider-load-public-100rps-pass.txt) | T61 open: nothing above about 100 req/s through the URL, no source outside the home network. No saved run restarts the public deploy under traffic. A whole restart is visible to clients |
| 23 | Public HTTPS URL with front and back office, up until the review | partial | `scripts/smoke-public.ts`, [deployed verification of `85fe4b8`](test-evidence/20261221T1113-T183-verify-deployed-85fe4b8-pass.txt), [UI walk](test-evidence/20261221T1114-T183-deployed-ui-85fe4b8-pass.txt) | Staying up is on the home host; check just before the review. No saved `smoke-public.ts` run of `85fe4b8` |
| 24 | Public repository with commit history | missing | none | No remote (T46, owner) |
| 25 | Diagram 1: components, whole bet journey, failures | met | [`diagrams/01-system.md`](diagrams/01-system.md) | |
| 26 | Diagram 2: AWS production, services justified | met | [`diagrams/02-aws-production.md`](diagrams/02-aws-production.md) | Not deployed (optional) |
| 27 | README: how to run, rules and levels, decisions, assumptions, AWS cost, what is missing | met | [README](../README.md) (risk numbers added by T117), [es](../README.es.md), [cost](aws-cost.md) | Long for a reviewer |
| 28 | Load test and results showing which guarantees hold | met | `loadtest/`, [suite](test-evidence/20261220T1939-T150-suite-1000-FAIL.txt), [chaos](test-evidence/20261220T1946-T150-chaos-pass.txt) | Every whole suite is saved as failed (row 18) |
| 29 | AI.md: tools, prompts, discarded answers, verification | met | [`AI.md`](../AI.md), [`ai-log.md`](ai-log.md) | |
| 30 | Video up to 5 minutes | missing | [script](video-script.md) only | Owner |
| 31 | Unfinished points and assumptions explained in the README | met | README "Known limitations", "Assumptions" | |

## Gaps, ordered by the score they risk

| Order | Gap | Rubric line at risk (points) | Who |
|---:|---|---|---|
| 1 | No public repository and no video (rows 24, 30). Before publishing, the owner decides on [publish check](publish-check.md) P1 and P3-P8 (third-party screenshots and skills without licence text, personal and infrastructure names); no real secret was found. P2, the brief, is decided (D019) | the whole delivery | owner |
| 2 | Closed: the server runs `85fe4b8` ([deployed verification](deployed-verification.md)). The video is recorded after the last redeploy | front (10), all claims | owner |
| 3 | The full-rate suite has never passed in one go (`hot-event` drops iterations); 1,200 req/s passed once and failed once; 1,500 req/s fails; the demo host sustains only about 200 req/s and fails at 400 (D191); the cause of the stalls is not identified (T143, T150, rows 4, 18). With k6 on a second machine 1,000 req/s passes 3 of 3 and 1,200 fails 3 of 3 (D188). Not tried: an expirer that backs off under load | performance (15) | supervisor |
| 4 | T58: one replica down not reliable; single database (row 20) | performance (15), infrastructure (15), consistency under crashes (25) | accepted unless more hardware |
| 5 | T61: no load from outside the home network, no saturation point, no restart of the public deploy under traffic (row 22) | performance (15), consistency (25) | owner + supervisor |
| 6 | No GitHub Actions run until the repository exists (CI workflow present) | code quality (5) | owner |
| 7 | Risk model: high rollers are flagged in most sessions, a fifth of casual players too, ; the daily net loss limit exists since T135 (D171) and is proven on the deployed server (T159). Documented (D165) | risk (20) | accepted |
| 8 | Closed (T118): the web Lows W1 and W2 of the T116 review; see [security review](security-review.md) | code quality (5), small | - |
| 9 | Closed: full workspace run [saved](test-evidence/20261221T1105-T182-main-merge-check-pass.txt). `smoke-public.ts` is not saved for `85fe4b8` | code quality (5), small | supervisor |
| 10 | Closed: diagram 1 and its SVG name the single expirer | infrastructure (15), very small | - |

## Automatic-fail rules

| Rule | Found a path? | Evidence |
|---|---|---|
| Duplicated charge | None found | Unique `(operation, reserveId)` claimed first, write-once answer, bet state machine under locks: [`T06`](test-evidence/20261218T0218-T06-idempotency-pass.txt), [crash run](test-evidence/20261219T1951-T108-crash-mid-batch-pass.txt), [SQL proof on the deployed server](test-evidence/20261221T0045-T159-failover-deployed-run3-script-accounting-FAIL.txt) |
| Negative balance | None found | `CHECK` constraints and `FOR UPDATE` on the wallet; [`T11` naive red](test-evidence/20261218T1011-T11-same-player-naive-red-FAIL.txt) shows the test can fail |
| Broken hard limit | None found | Limits evaluated inside `wallet_reserve` under the wallet lock: [`T11`](test-evidence/20261218T1013-T11-concurrency-pass.txt). The three arguable points of row 15 |

## Rubric

Scores assume the repository is public and the video is delivered. The web screens were not inspected visually in this audit.

| Line | Score |
|---|---:|
| Money consistency (25) | 23 |
| Risk detection, rules, levels (20) | 18 |
| Infrastructure and diagrams (15) | 12 |
| Measured performance (15) | 11 |
| Front, simulator, back office (10) | 8 |
| Judgement, decisions, AI use (10) | 8 |
| Code quality and tests (5) | 4 |
| **Total** | **84** |

**2026-12-21 second re-judge: 83 became 84.** Performance +1: with k6 on a second machine 1,000 req/s for 5 minutes passes three times out of three ([1](test-evidence/20261221T0351-T176-remote-1000-1-pass.txt), [2](test-evidence/20261221T0403-T176-remote-1000-3-pass.txt), [3](test-evidence/20261221T0414-T176-remote-1000-5-pass.txt); D188). No more than one: 1,200 req/s fails all three of those runs ([1](test-evidence/20261221T0357-T176-remote-1200-2-FAIL.txt), [2](test-evidence/20261221T0408-T176-remote-1200-4-FAIL.txt), [3](test-evidence/20261221T0419-T176-remote-1200-6-FAIL.txt)), `hot-event` is unchanged and the demo host was not measured as a server at that date (it was later, D191).

**2026-12-21 re-judge: 80 became 83.** Money +1: failover on the deployed server with the SQL proof (40 of 40 wallets exact, no bet with two debits, expired holds released) and the daily limit exact at 25,000.00 on the server. Risk +1: the daily net loss limit and the live odds floor (D171, D182) are implemented, reviewed and proven deployed. Front +1: the UI checked on the deployed hosts in en, es, pt with no console error and the findings fixed (T170, T171). Performance stays at 10 (T172: three more 1,000 req/s runs, 2 of 3 pass, D184): `hot-event` still fails `dropped_iterations` in about half of the runs (T157 measured, not adopted, D183) and 1,200 req/s is a coin flip. Infrastructure stays at 12: one host is one failure domain and a killed container does not restart by itself. Still owner-only: public repository and video.

**T151 (figures updated, score not re-judged).** The runs on the final code (T150: 1,000 req/s passes, 1,200 req/s passes once and fails once, `hot-event` fails; 1,500 req/s fails, last run before the final code) replace the figures above; row 4 is partial. The paragraphs below are the history of the score and have not been re-scored.

**T134: 81 became 80.** Performance loses one point for what the new runs show: two suites on a quiet PC failed in different scenarios, 1,100 req/s did not pass, and on the demo host 1,000 req/s is far out of reach (about 200 to 300, one run at each rate). The second good chaos run adds no point: T58 stays open.

**T125.** Performance lost one point: on the current code the mixed scenario at full rate failed p99 and errors, which it passed before (the older code failed the same way on this machine, D167).

**T126: 80 became 81.** That point returns: after a Docker restart the current code passes the mixed scenario at full rate (p99 95.1 ms) and the chaos suite. No more than that: each is one good run after several failed ones, the suite still fails in one go (`hot-event` after `reserve-1000rps`), and T58 and T60 stay open.

**Why 80 became 81.** Risk gains one point: every threshold now has a measured reason and the false positives are stated (T117). It gains no more, because those numbers also show a high-roller false positive and no daily loss limit, on invented players. No other line moves: T111-T113 fixed faults and timings without a new load run or visual audit, and T115-T116 closed small risks without new proof for any rubric line that was short of points.
