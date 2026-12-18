# Betting risk wallet - GANNAR technical challenge

> Spanish version: [README.es.md](README.es.md)

A service that decides in real time whether to accept a sports bet, caps how much the house can lose, and keeps simulated balances consistent under 1,000 requests per second, retries, out-of-order results and crashes. It includes a player front, an activity simulator and a back office in GANNAR's visual identity.

**Status:** in progress. Specs are in [`specs/`](specs/), the API contract in [`contracts/openapi.yaml`](contracts/openapi.yaml), the task plan in [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md), decisions in [`docs/decisions.md`](docs/decisions.md) and saved test runs in [`docs/test-evidence/`](docs/test-evidence/).

The final README (how to run, risk rules and levels, guarantees and their proof, decisions and alternatives, assumptions, AWS monthly cost, load test results, what is missing) is task T42.

## Performance so far (T18, D118)

On the local multi-replica stack (3 API replicas, Caddy, PostgreSQL 17, k6 on the same 16-core machine), the full k6 suite passes at full rate: reserve p50 9.3 ms / p99 62 ms at ~996 req/s for 5 minutes, zero 5xx, clean reconciliation (`docs/test-evidence/20261218T1204-T18-k6-all-pass.txt`). The tail was the hold-expiry job, not the bets: a batch of 500 expirations held hundreds of wallet locks and every event-liability row for ~0.3-0.9 s. Batches of 25 brought the reserve p99 from 837 ms to 62-67 ms.

**Hot wallet trade-off.** Every money operation on a wallet holds that wallet's row lock until it commits: reserve ~1.6 ms, debit and settle ~0.8 ms, plus ~0.6 ms for the durable commit. So one wallet processes ~400 reserves per second. 50 simultaneous bets on the same wallet wait for each other: p50 ~100-120 ms, p99 ~130-200 ms. This is deliberate. The lock is what makes a double spend impossible, and the decision row commits together with the money. Mixed traffic over many players is not affected.
