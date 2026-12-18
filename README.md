# Betting risk wallet - GANNAR technical challenge

> Spanish version: [README.es.md](README.es.md)

A service that decides in real time whether to accept a sports bet, caps how much the house can lose, and keeps simulated balances consistent under 1,000 requests per second, retries, out-of-order results and crashes. It includes a player front, an activity simulator and a back office in GANNAR's visual identity.

**Status:** in progress. Specs are in [`specs/`](specs/), the API contract in [`contracts/openapi.yaml`](contracts/openapi.yaml), the task plan in [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md), decisions in [`docs/decisions.md`](docs/decisions.md) and saved test runs in [`docs/test-evidence/`](docs/test-evidence/).

The final README (how to run, risk rules and levels, guarantees and their proof, decisions and alternatives, assumptions, AWS monthly cost, load test results, what is missing) is task T42.
