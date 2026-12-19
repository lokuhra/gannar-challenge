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

## Limits you may hit

- The player front allows 300 requests per minute and 20 logins per minute per IP address (`429` with `Retry-After`).
- Five wrong passwords for one account from one address block that account for that address for one minute.
- The browser simulator is capped at 200 requests per second, 120 seconds and 200 players, one run at a time.

These limits protect a shared demo on a single host. They are not the capacity of the service: load is measured with k6 against the local multi-replica stack (see the README, "Measured performance"). To run k6 or the provider API against the public URL you need the provider key, which is sent privately and is not in the repository.

## Where the evidence is, by rubric line

Every run is saved under `docs/test-evidence/`; `*-red-FAIL.txt` files are the failing runs kept on purpose. Where each acceptance criterion is proven is listed in the README and in `IMPLEMENTATION_PLAN.md` ("Spec coverage").

| Rubric line (points) | Read | Proof to open |
|---|---|---|
| Money consistency under load and crashes (25) | `specs/003-wallet-api.md`, README "Money consistency" | `20261218T1115-T15-crash-mid-batch.md` (20,000 settles with replicas and Postgres killed), `20261218T1113-T15-crash-mid-batch-red-FAIL.txt` (the same run breaking a naive settle), `20261218T1013-T11-concurrency-pass.txt`, `20261218T0218-T06-idempotency-pass.txt` |
| Risk detection, rules, levels and why (20) | `specs/002-risk-model.md`, README "Risk model", D111, D142 in `docs/decisions.md` | `20261218T0932-T10-risk-pass.txt`, `20261218T0801-T09-rules-pass.txt`, `20261219T0140-T54-k8-prod-public-smoke-pass.txt` |
| Infrastructure and diagrams (15) | `docs/diagrams/01-system.md`, `docs/diagrams/02-aws-production.md`, `docs/aws-cost.md`, `infra/prod/`, `specs/005-deploy-and-ops.md` | `20261218T1452-T19-prod-smoke-final-pass.txt`, `20261218T1349-T17-chaos-pass.txt`. The AWS design is not deployed |
| Measured performance (15) | README "Measured performance" and "Known limitations", D118, D147, D148 | `20261219T1143-T60-k6-all-full-rate-FAIL.txt`, `20261219T1151-T60-k6-hot-event-k8-FAIL.txt` (`hot-event` is not fully met), `20261218T1155-T18-expiry-batch-25-pass.txt`. With a replica down, the p99 and zero-error targets do not hold in every run (D147) |
| Front, simulator and back office in GANNAR style (10) | `docs/design-tokens.md`, `specs/004-apps.md`, the tour above | `20261219T0144-T68-e2e-2-pass.txt`, screenshots in `T53-screens/` |
| Judgement, decisions, alternatives and use of AI (10) | `docs/decisions.md`, `AI.md`, `docs/threat-model.md`, `docs/security-review.md` | `IMPLEMENTATION_PLAN.md`, loop log |
| Code quality and tests (5) | `conventions/13-tdd.md`, `conventions/14-code-quality-doctors.md` | `20261219T0230-T69-test-api-pass.txt`, `20261219T0231-T69-quality-pass.txt` |
