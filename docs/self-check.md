# Self-check against the brief (T45, 2026-12-19 03:15 UTC)

Written as a reviewer who wants to fail us. Read: the brief (PDF), [spec 001](../specs/001-challenge-requirements.md), `loop-a/phase-0` (`6590016`) and what `main` has that it has not (T62 diagram costs and tests). Nothing heavy was run (the machine was in use): no stack, k6, chaos or test suite. Results quoted below are saved runs, read and not repeated. The only live checks were read-only calls to the public hosts (`/health`, login as `viewer`, active rule set).

**Not read or not looked at:** back office auth code, the simulator, the web screens (no visual check), the diagrams themselves, the content of most test files. Scores for those rest on saved evidence.

## Verdict

- **Today the delivery cannot be reviewed.** There is no public repository (`git remote -v` is empty, T46 open) and no video (`docs/video-script.md` only). Both are required deliverables.
- **Update (T74):** the public demo now runs `85a87d3` (redeploy [`T59`](test-evidence/20261219T0507-T59-redeploy-bosgame-85a87d3-pass.txt)), which has the player login, K = 8, the T69 retry fix (F2) and D151 (F1). The text below was written when it ran `83900ef`; F1 and F2 are marked as fixed and deployed. `loop-a/phase-0` has one commit that `main` lacks (D153, simulator results follow the odds), not deployed.
- **At the time of writing the public demo ran `83900ef`**, older than T67, T68, T69 and D149, so the README described features and fixes that were not there.
- **One defect found in the running system:** the hourly demo reset could not restore the rules (F1; fixed in the code, D151, and deployed in `85a87d3`; the hourly job itself has not been observed live since).
- Once published, redeployed and recorded, the estimate is **76/100** (pass mark 70). It is an estimate by the author's side, so treat it as optimistic.

## Automatic-fail rules

| Rule | Found a path? | Evidence | What is missing or weak |
|---|---|---|---|
| Duplicated charge | **None in the provider API or SQL.** **A narrow one in the web player at `83900ef`, fixed and deployed in `85a87d3`** (F2) | Unique `(operation, reserveId)` claimed first, write-once answer, bet state machine under the wallet and bet locks. [`T06-idempotency-pass`](test-evidence/20261218T0218-T06-idempotency-pass.txt), [`T58-crash-mid-batch-pass`](test-evidence/20261219T0244-T58-crash-mid-batch-pass.txt), [`T17-kill-replica-pass`](test-evidence/20261219T0239-T17-kill-replica-pass.md) | Redeploy |
| Negative balance | **None found** | `CHECK (balance >= 0)`, `CHECK (held <= balance)`, `FOR UPDATE` on the wallet, ledger kinds constrained in one direction each; [`T11-same-player-naive-red`](test-evidence/20261218T1011-T11-same-player-naive-red-FAIL.txt) shows the test can fail | Nothing |
| Broken risk rule (hard limits) | **None found** | Limits evaluated in `wallet_reserve` under the wallet lock; event rows locked and capped per shard; [`T11-concurrency-pass`](test-evidence/20261218T1013-T11-concurrency-pass.txt) | Three things a reviewer could argue (below) |

Arguable points on risk rules, none of them a hard limit passed by one cent:

1. **Level lag.** The score is applied after the money commit, so a burst that should escalate a player is decided at the old level (D121). Bounded by the old level's velocity cap.
2. **Rule cache.** If `NOTIFY` is lost, a replica applies the previous rule version for up to 5 s after a limit is tightened. The decision records the version used.
3. **`isLive` of foreign events is the provider's word.** A request that says `false` gets the pre-match maximum stake (500 instead of 250). Only our own demo matches are checked (`demo-price-guard.ts`).

## Findings

### F1. The demo reset cannot restore the rules in production (fixed in the code, D151; deployed in `85a87d3`)

**Fixed (T45, D151):** `baselineKeepingActive` publishes the baseline limits with the active K and keeps an event cap that is above the baseline's. Tests: `apps/api/test/demo/baseline-rules.test.ts` (K = 1 and K = 8, red run `*-T45-F1-demo-reset-baseline-red-FAIL.txt`) and `demo-reset.test.ts` (starts at K = 8 on a real database, `*-T45-F1-demo-reset-db-pass.txt`). The public demo had the defect until the `85a87d3` deploy. What follows is the finding as it was written.


- The deploy publishes rule set v2 with `eventLiabilityShards` 8 (`infra/prod/bosgame/deploy.sh`, D142). Confirmed live: `GET /api/backoffice/rules/active` answers version 2, K = 8.
- `demo-reset.job.ts` republishes version 1, which has K = 1. `rule-set-validation.ts` (`checkTransition`) refuses any change of K, so the job logs a warning and restores nothing, every hour.
- Effect: whoever logs in with the public `operator` password can publish limits that stay (for example a tiny maximum stake, so every bet of the review traffic is rejected, or a huge one). With K > 1 a raised event-liability cap cannot even be lowered again by hand (D122).
- The README ("rules ... are restored to the baseline every hour") is false on the deployed system.
- Found by reading the code and the live active version; **not reproduced by a test**. Player overrides are still cleared.
- Fix: restore the baseline limits keeping the active K (and the active event cap when lower is refused), with a test that starts at K = 8.

### F2. The deployed web player can place the same bet twice

At `83900ef`, `apps/web/lib/player/handlers.ts` makes `W-${randomUUID()}` per request, so a retry after a lost answer is a second bet and a second charge. **Fixed by T69 (D930) and deployed in `85a87d3`:** the BFF now derives the reserveId from one key per bet attempt, so a retry is the same bet. Before that fix a reviewer who cuts the network while betting could call this a duplicated charge.

### F3. A result for an expired hold is refused and not kept (fixed after this check, D150)

If the debit never arrives within 120 s, a later `settle` answers `409 RESERVE_EXPIRED` and the whole call rolls back: nothing in `inbox_events` or `dead_letters`. The same holds for other refused results (payout above potential, amount mismatch). No money is wrong, but the brief says "results are preserved", and a won bet leaves only an HTTP status in the request log. Spec 003 allowed it; a reviewer may not.

**Fixed later the same day (D150):** a refused settle is now kept in `dead_letters` with reason `REFUSED_RESULT`, the request and the refusal; money, bet and key stay untouched and a corrected settle is still applied. Test: [`refused-results.test.ts`](../apps/api/test/out-of-order/refused-results.test.ts), red run and green run saved as `T45-f3-refused-results`.

### F4. Smaller

- ~~`loop-a/phase-0` and `main` have diverged~~ merged: D149, the README and `AI.md` are on `main` and deployed. Only D153 (`f1393bd`) is still on `loop-a/phase-0` alone.
- The company's PDF brief is tracked in git and would become public with the repository (owner decision).
- Review traffic needs the provider key: it is "sent privately", so it must be in the delivery message.
- Open Low findings S2, S5-S9 in [`security-review.md`](security-review.md).

## Rubric

Scores assume the repository is public. "Now" is the deployed system where it differs.

| Line | Score | Evidence | Why not full marks |
|---|---:|---|---|
| Money consistency (25) | **21** (now 19, F2) | Above, plus [`T07-reconciliation-pass`](test-evidence/20261218T0532-T07-reconciliation-pass.txt) | F3; one PostgreSQL node; a whole restart is visible to clients for 14-19 s; k6 players are not checked against a provider expectation |
| Risk (20) | **16** (now 14, F1) | [spec 002](../specs/002-risk-model.md), [`T10-risk-pass`](test-evidence/20261218T0932-T10-risk-pass.txt), [`T09-rules-pass`](test-evidence/20261218T0801-T09-rules-pass.txt) | F1; thresholds have a one-line reason each and no data behind them (no false-positive figure, no expected loss); the three arguable points; signals are tuned only against our own simulator profiles |
| Infrastructure and diagrams (15) | **12** | [diagram 1](diagrams/01-system.md), [diagram 2](diagrams/02-aws-production.md), [cost](aws-cost.md), [`T19-prod-smoke`](test-evidence/20261218T1452-T19-prod-smoke-final-pass.txt) | AWS not deployed (optional); demo is one host with one database; deploy is behind the code |
| Measured performance (15) | **9** | Full rate 1,000 req/s, reserve p99 64 ms: [`T16-reserve-1000rps`](test-evidence/20261218T1452-T16-reserve-1000rps.md) | That run is older than the changes to the money path; after them only 30% of the rate ([`T58-k6-30pct`](test-evidence/20261219T0257-T58-k6-reserve-30pct-auth-pass.txt)). Public p99 over 300 ms (bet 355, settle 846, 76 samples). Replica-down target not met (D147, [`FAIL`](test-evidence/20261219T0226-T17-replica-down-FAIL.md)). Load generator on the same machine |
| Front, simulator, back office (10) | **7** | [`T68-e2e-2-pass`](test-evidence/20261219T0144-T68-e2e-2-pass.txt) (83 passed, axe) | Not inspected visually in this check; es/pt not reviewed by a native speaker; the deployed front lacks the live matches |
| Judgement, decisions, AI use (10) | **8** | [`decisions.md`](decisions.md), [`AI.md`](../AI.md), [`ai-log.md`](ai-log.md) | README is very long for a reviewer; several statements are true of the branch and not of the URL |
| Code quality and tests (5) | **4** | [`T69-quality-pass`](test-evidence/20261219T0231-T69-quality-pass.txt), [`T69-test-api-pass`](test-evidence/20261219T0230-T69-test-api-pass.txt), [`T40-login-burst-pass`](test-evidence/20261219T0304-T40-login-burst-pass.txt) | No single full run on the final commit; CI has never run (no remote) |
| **Total** | **77 once redeployed with F1 open would be 75; with F1 fixed, 77** | | |

The sum of the column is 77 with F1 fixed and F2 gone by redeploy. With F1 left open it is 75; as deployed now it is 73, and 0 in practice until the repository exists.

## Gaps, by points per hour

Required deliverables first: without them the score does not count. Times are rough; agent work includes writing and running the targeted tests.

| Order | Work | Who | Time | Points at stake |
|---:|---|---|---|---|
| 0a | Publish the public repository (decide about the PDF first), with the provider key in the delivery message | owner + supervisor | 20 min | all |
| 0b | Record the video | owner | 1 h | required deliverable |
| 1 | Merge `loop-a/phase-0` into `main` and redeploy (owner OK), then public smoke | supervisor | 30 min | about 4 (F2, D149, live matches, README true) |
| 2 | Fix F1 with a test at K = 8, before that redeploy | lane A | 30 min | 2, and protects the review session |
| 3 | On a quiet machine, the whole k6 and chaos suite on the final commit | supervisor | 1 h, mostly waiting | 2-3 (performance) |
| 4 | Public latency with the D148 script (two runs of 600 s) | supervisor | 30 min | 1-2 |
| 5 | ~~F3: store refused results in `dead_letters` with the reason~~ done (D150) | lane A | 1-2 h | 1 |
| 6 | ~~Short "verify in 10 minutes" block at the top of the README; say what is deployed~~ done (it tells how to compare `/health` with the commit) | lane A | 20 min | 0-1 |
| 7 | A table of signal hits and false positives per simulator profile, with the expected loss the caps allow: hits table done ([`risk-signal-hits.md`](risk-signal-hits.md)), **it shows 3 of 6 casual players reaching MEDIUM and `LONGSHOT_ACCA` never firing**; expected loss not done | lane A | 1 h | 1 |
| 8 | Failover capacity (database on its own disk, 4th replica), then re-measure | supervisor + lane A | half a day, uncertain | 1-2 |
| 9 | AWS proof run | owner + lane A | hours, costs money | 1-2 |
