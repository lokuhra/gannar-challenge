# 001 - Challenge requirements (from the brief)

**Status:** Approved (it is the brief) · **Date:** 2026-12-17 · **Source:** `prueba-tecnica-senior-fullstack-developer-gannar-req-2026-0010.pdf` (not part of the public copy; this file and `docs/brief-compliance.md` carry its content)

## Goal
A service that decides in real time whether to accept a bet, caps how much the house can lose before committing funds, and keeps simulated balances consistent under load and failures. Deadline: 3 calendar days. Pass mark 70/100.

## Provider behaviour to survive
- **Concurrency:** >1,000 requests/s in big matches; several of one player in the same millisecond.
- **Retries:** resend after 2 s without answer; may also resend after a response, or after a service restart.
- **Out of order:** up to 20,000 results per minute at match end; a settle may arrive before the debit is confirmed.

## Operations (we define response formats)
`reserve` (accept/reject), `debit` (confirm charge of an accepted bet), `settle` (result; includes payout if won), `cancel` (void and refund). `reserve` payload example: `reserveId, playerId, currency, stake, potentialPayout, selections[{eventId, market, odds, isLive}]`.

## Components
Player front (>= 1 match with odds, place bets, same reserve/debit/settle flow) · Activity simulator (players, bets, amounts, frequency, results) · Back office (per-player risk yes/no, level, signals, requests analysed, per-bet decision, edit rules, change history). Simulated balances. GANNAR colors, typography and components. An operator changes limits **without deploying code** and can query decisions and change history.

## Acceptance criteria

### Guarantees (rubric: 25 pts + disqualifying)
- **CA-1:** A rejected bet leaves the balance intact (no ledger row).
- **CA-2:** Balance is always >= 0 and risk rules hold under concurrent requests (same player, same millisecond).
- **CA-3:** Retries of the same request never duplicate money movements (before/after response, after restart, concurrent duplicates). Same key + different payload is rejected.
- **CA-4:** Results are preserved even if the service fails while processing them; out-of-order settle is stored and applied exactly once.
- **CA-5:** p99 of decisions < 300 ms at 1,000 req/s, measured and saved.
- **CA-6:** Service keeps answering if one instance dies; restarting during traffic loses/duplicates nothing.

### Risk (20 pts)
- **CA-7:** Documented risk model: signals, levels, thresholds, reject conditions and why these rules (README + spec 002).
- **CA-8:** Limits are editable at runtime by an operator without deploy, versioned, audited, with change history.
- **CA-9:** Every decision is explainable: reason codes + signal values + rule-set version, queryable per bet.

### Delivery (see `IMPLEMENTATION_PLAN.md` final checklist)
- **CA-10:** Public HTTPS URL with player front and back office, reachable until the review.
- **CA-11:** Public repo with a commit history that shows the work.
- **CA-12:** Two diagrams: (1) components, full bet journey, failure behaviour; (2) AWS production architecture with justified services. AWS deployment optional.
- **CA-13:** README: how to run, risk rules and levels, decisions and alternatives, assumptions, estimated monthly AWS cost at the described load, what is missing and how to solve it.
- **CA-14:** Load test + results demonstrating which guarantees hold.
- **CA-15:** `AI.md`: tools used, prompts that worked, answers discarded, how each was verified.
- **CA-16:** Video <= 5 min: a bet from the front, simulator activity, a rejection with intact balance, back office explaining players' risk level.
- **CA-17:** Logs are enough to explain a concrete rejection and where response time goes.
- **CA-18:** UI available in `en`, `es`, `pt`; code and docs in English only.

## Out of scope
Real money, real KYC, real payment rails, real odds feed.
