# Reviewer guide

## Where it is

| What | URL |
|---|---|
| Player front | <https://gannar.sealwise.org> |
| Back office and simulator | <https://gannar-backoffice.sealwise.org> |
| Which commit is running | <https://gannar.sealwise.org/health> |

All money is simulated.

## Demo accounts (public on purpose)

| Role | User | Password |
|---|---|---|
| Operator: edits rules, overrides levels, runs the simulator | `operator` | `operator-demo` |
| Viewer: read only | `viewer` | `viewer-demo` |
| Player: five fixed accounts, shared by everyone | `player1` to `player5` | `player-demo` |

Player accounts are shared, so another visitor may have changed the balance or the risk level of one. If so, use another. Rules and level overrides go back to the baseline every hour.

## 10-minute tour

The interface is available in English, Spanish and Portuguese (language menu).

1. **Place a bet (2 min).** Open the player front, pick an odd, log in as `player1`, enter a stake of `10` and place it. The balance shows the held stake at once. Open **My bets** and use **Finish match** to settle it.
2. **See a rejection that leaves the money intact (1 min).** Pick an odd again and stake `900`. The answer is "Bet rejected", with the reason (above the maximum stake) and the balance unchanged.
3. **Read the decision (1 min).** Log in to the back office as `operator`. **Decisions** shows both bets; open the rejected one to see every limit checked, the player's score, signals, level and the rule-set version.
4. **Run the simulator (2 min).** In **Overview**, start the simulator at the bottom of the page with a short duration. Watch requests per second, accepted against rejected, rejections by reason and the live decisions. When it ends it reports the reconciliation of its own run.
5. **Watch the system (1 min).** **Operations** shows requests per second, latency per stage, rejections and the slowest decisions of the last 5 minutes.
6. **Change a rule (2 min).** **Rules**: lower the maximum stake, give a reason and publish. A new version appears in the history with who, when and the difference, and the next bet is judged by it without a restart. As `viewer` the same action is not allowed.
7. **Risky players (1 min).** **Players** lists levels and signals; open one to see the score breakdown. An operator can override the level, with a reason.

## Provider API walkthrough

The provider API is served on the player host under `/v1/*`. It needs the provider key, which is sent privately. Run these in bash (Git Bash on Windows). `RUN` keeps your ids apart from those of other visitors.

```bash
export PROVIDER_KEY='<the key you received>'
BASE=https://gannar.sealwise.org
RUN=$(date +%s)

call() { # call <path> <<JSON ... JSON
  curl -sS -w '\nHTTP %{http_code}\n' -X POST "$BASE$1" \
    -H "x-provider-key: $PROVIDER_KEY" -H 'content-type: application/json' -d @-
}
wallet() { curl -sS "$BASE/v1/demo/players/rv-$RUN/wallet" -H "x-provider-key: $PROVIDER_KEY"; echo; }
```

Values such as `decisionId`, `ruleSetVersion` and the timestamps differ on every run.

**1. Create a player with 100.00**

```bash
call /v1/demo/players <<JSON
{"players":[{"playerId":"rv-$RUN","displayName":"Reviewer","openingBalance":"100.00","currency":"USD"}]}
JSON
```

`201`: a list with the player and its balance, `total 100.00`, `held 0.00`, `available 100.00`. Sending it again changes nothing.

**2. Reserve: decide the bet and hold the stake**

```bash
RESERVE='{"reserveId":"rv-'$RUN'-1","playerId":"rv-'$RUN'","currency":"USD","stake":"10.00","potentialPayout":"20.00","selections":[{"eventId":"E-rv-'$RUN'","market":"Match winner","odds":"2.00","isLive":false}]}'
call /v1/wallet/reserve <<<"$RESERVE"
```

`200`:

```json
{"reserveId":"rv-...-1","decisionId":"...","decision":"ACCEPTED","reasonCodes":[],"riskLevel":"LOW","ruleSetVersion":1,
 "balance":{"playerId":"rv-...","currency":"USD","total":"100.00","held":"10.00","available":"90.00"},
 "holdExpiresAt":"...","idempotentReplay":false,"decidedAt":"..."}
```

A rule refusal is also `200`, with `"decision":"REJECTED"`, the `reasonCodes` and the balance untouched.

**3. Debit: confirm the charge** (within 120 s of the reserve, or the hold expires)

```bash
call /v1/wallet/debit <<JSON
{"reserveId":"rv-$RUN-1","playerId":"rv-$RUN","amount":"10.00"}
JSON
```

`200`: `"operation":"DEBIT","outcome":"APPLIED","betState":"DEBITED"`, balance `total 90.00`, `held 0.00`, `available 90.00`.

**4. Settle: the bet won**

```bash
SETTLE='{"reserveId":"rv-'$RUN'-1","playerId":"rv-'$RUN'","result":"WON","payout":"20.00"}'
call /v1/wallet/settle <<<"$SETTLE"
```

`200`: `"operation":"SETTLE","outcome":"APPLIED","betState":"SETTLED"`, balance `total 110.00`, `held 0.00`, `"idempotentReplay":false`.

**5. The same request again**

```bash
call /v1/wallet/settle <<<"$SETTLE"
wallet
```

`200` with the stored answer of step 4, now `"idempotentReplay":true`. The wallet is still `110.00`: it is not paid twice. The same holds for the reserve and the debit.

**6. The same id with a different payload**

```bash
call /v1/wallet/settle <<<"${SETTLE/20.00/15.00}"
```

`409`:

```json
{"code":"IDEMPOTENCY_CONFLICT","message":"reserveId already used for this operation with a different payload","requestId":"..."}
```

Nothing changes.

**7. Cancel: the hold goes back**

```bash
call /v1/wallet/reserve <<<"${RESERVE//-1\"/-2\"}"
call /v1/wallet/cancel <<JSON
{"reserveId":"rv-$RUN-2","playerId":"rv-$RUN","reason":"event abandoned"}
JSON
wallet
```

The reserve answers `ACCEPTED` with `held 10.00`; the cancel answers `200` with `"operation":"CANCEL","betState":"CANCELLED"`; the wallet is `total 110.00`, `held 0.00`. A cancel after the debit refunds the stake the same way.

Also worth trying: a settle sent before the debit is applied at once and the later debit answers `"outcome":"ALREADY_APPLIED"`; a settle for a bet that does not exist yet answers `202` `"status":"PARKED"` and is applied once when the reserve arrives; a missing or wrong key answers `401`; a malformed body answers `400`.

### The same checks, automated

`scripts/review-traffic.ts` plays these scenarios and more (concurrent copies, a burst of one player, rule refusals, bad input, a mixed load that checks every final balance to the cent). Node 24, no install:

```bash
PROVIDER_KEY=... node scripts/review-traffic.ts --url https://gannar.sealwise.org
# options: --players 20 --rps 20 --seconds 60 --only retries,burst,load
# reconciliation (ledger against balances), with the operator account:
OPERATOR_USER=operator OPERATOR_PASSWORD=operator-demo PROVIDER_KEY=... \
  node scripts/review-traffic.ts --url https://gannar.sealwise.org \
  --backoffice-url https://gannar-backoffice.sealwise.org
```

The key is read only from the environment and never printed. Every scenario prints `PASS` or `FAIL` with what was expected and what came back. Exit code: `0` all passed, `1` a check failed, `3` nothing failed but a result could not be read (the API kept answering `429`/`503`). A `429` or `503` is retried with the same id and counted, never reported as a money error. The load is capped at 100 requests per second, 600 seconds and 200 players.

## Limits you may hit

- The player front allows 300 requests per minute and 20 logins per minute per IP address on each of its 2 web replicas (`429` with `Retry-After`).
- Five wrong passwords for one account from one address block that account for that address for one minute.
- The browser simulator is capped at 200 requests per second, 120 seconds and 200 players, one run at a time.

These limits protect a shared demo on a single host. They are not the capacity of the service: load is measured with k6 against the local multi-replica stack (see the README, "Measured performance"). To run the provider API or the k6 provider scenarios against the public URL you need the provider key, which is sent privately and is not in the repository. The commands (including the k6 browser-like run, which needs no key) are in the README, "For reviewers: load against the public URL".

## Where the evidence is, by rubric line

Every run is saved under `docs/test-evidence/`; `*-red-FAIL.txt` files are the failing runs kept on purpose. Where each acceptance criterion is proven, with its test, saved run and honest status, is in [`ca-traceability.md`](ca-traceability.md).

| Rubric line (points) | Read | Proof to open |
|---|---|---|
| Money consistency under load and crashes (25) | `specs/003-wallet-api.md`, README "Money consistency" | `20261218T1115-T15-crash-mid-batch.md` (20,000 settles with replicas and Postgres killed), `20261218T1113-T15-crash-mid-batch-red-FAIL.txt` (the same run breaking a naive settle), `20261218T1013-T11-concurrency-pass.txt`, `20261218T0218-T06-idempotency-pass.txt` |
| Risk detection, rules, levels and why (20) | `specs/002-risk-model.md`, README "Risk model", D111, D142 in `docs/decisions.md` | `20261218T0932-T10-risk-pass.txt`, `20261218T0801-T09-rules-pass.txt`, `20261219T0140-T54-k8-prod-public-smoke-pass.txt` |
| Infrastructure and diagrams (15) | `docs/diagrams/01-system.md`, `docs/diagrams/02-aws-production.md`, `docs/aws-cost.md`, `infra/prod/`, `specs/005-deploy-and-ops.md` | `20261218T1452-T19-prod-smoke-final-pass.txt`, `20261218T1349-T17-chaos-pass.txt`. The AWS design is not deployed |
| Measured performance (15) | README "Measured performance" and "Known limitations", D118, D147, D148 | k6 on a second machine (D188): 1,000 req/s 3 of 3, 1,200 req/s 0 of 3 (`*-T176-remote-*`). Full suite of 2026-12-20: `20261220T1939-T150-suite-1000-FAIL.txt` (1,000 req/s passes; only `hot-event` fails, on dropped iterations), `20261220T1930-T150-official-1200-b-pass.txt` and `20261220T1924-T150-official-1200-a-FAIL.txt` (1,200 req/s is not a sure pass), `20261220T1946-T150-chaos-pass.txt`, `20261220T1949-T150-crash-pass.txt`. 1,500 req/s fails, not re-run since (`20261220T1651-T147-ab-base-1-FAIL.txt`; D176, D177, D180). Earlier runs of the same day failed in other scenarios: `20261220T0228-T127-clean-k6-all-1-FAIL.txt`, `20261220T0237-T127-clean-k6-all-2-FAIL.txt`, `20261220T0249-T128-clean-rate-steps-pass.txt`. Demo host (older commit) `20261220T0311-T128-bosgame-rate-idle-pass.txt` (holds about 200 to 300 req/s) and `20261220T0257-T128-bosgame-k6-all-FAIL.txt`; `20261220T0243-T127-clean-chaos-all-pass.txt` and `20261220T0037-T125-chaos-after-docker-restart-pass.txt` (two good runs; T58 stays open), earlier runs `20261220T0046-T125-k6-all-clean-machine-FAIL.txt`, `20261219T2255-T125-k6-all-full-rate-FAIL.txt`, `20261219T2326-T125-chaos-all-FAIL.txt`, `20261219T2359-T125-reserve-idle-machine-FAIL.txt`, `20261220T0016-T125-reserve-apps-closed-FAIL.txt`, `20261218T1155-T18-expiry-batch-25-pass.txt`, public latency `20261219T0627-T59-latency-public-from-bosgame-pass.txt` (and the run that missed from the owner's PC, `20261219T0601-T59-latency-public-after-probe-fix-FAIL.txt`). With a replica down, the p99 and zero-error targets do not hold in every run (D147) |
| Front, simulator and back office in GANNAR style (10) | `docs/design-tokens.md`, `specs/004-apps.md`, the tour above | 147 browser tests pass and 15 are skipped on the local stack (`20261221T1102-T182-e2e-pass.txt`). Current screens at 1440 and 390 px in `T121-screens/`: home, live tab, bet slip, accepted bet and back office (overview, decisions, one decision, rules). Against the gannar.com references: `T105-screens/` and `T106-screens/` |
| Judgement, decisions, alternatives and use of AI (10) | `docs/decisions.md`, `AI.md`, `docs/threat-model.md`, `docs/security-review.md` | `IMPLEMENTATION_PLAN.md`, loop log |
| Code quality and tests (5) | `conventions/13-tdd.md`, `conventions/14-code-quality-doctors.md` | `20261221T1105-T182-main-merge-check-pass.txt` (1,724 tests, typecheck, lint), `20261221T1106-T182-quality-doctors-pass.txt` (both quality gates) |
