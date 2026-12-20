# 003 - Wallet API (provider operations)

**Status:** Approved (supervisor decision) · **Date:** 2026-12-17 · **Tasks:** T02, T03, T04, T05, T09, T10

## Goal
Four idempotent operations that move simulated money correctly under concurrency, retries, restarts and out-of-order events. Formats are frozen in `contracts/openapi.yaml`.

## Money model
- Wallet: `balance` (total funds) and `held` (funds reserved for accepted-but-not-yet-charged bets). `available = balance - held`. Constraints: `balance >= 0`, `held >= 0`, `held <= balance`.
- Amounts are integer minor units (2 decimals) in storage, decimal strings on the wire (`"20.00"`). Odds are decimal strings with at most 2 decimals. No floats anywhere.
- Append-only `ledger` rows carry `balance_delta` and `held_delta`; invariant checked by the reconciliation query: `wallet.balance = opening + sum(balance_delta)` and `wallet.held = sum(held_delta)`. It also checks today's (UTC) daily loss counter of each player against the ledger (autonomous decision, see D173).

| Operation | Effect |
|---|---|
| `reserve` ACCEPTED | `held += stake` (ledger `HOLD`) |
| `reserve` REJECTED | nothing (decision row only) |
| `debit` | `balance -= stake`, `held -= stake` (ledger `DEBIT`) |
| `settle` WON | after charge: `balance += payout` (ledger `PAYOUT`) |
| `settle` LOST | no money moves (stake already charged) |
| `settle` VOID | same as cancel |
| `cancel` before debit | `held -= stake` (ledger `RELEASE`) |
| `cancel` after debit | `balance += stake` (ledger `REFUND`) |

## State machine
`reserved -> debited -> settled | cancelled`, `reserved -> settled | cancelled | expired` (settle before debit applies an implicit debit atomically), terminal states reject everything except an identical replay. Unknown transitions return `409 INVALID_STATE` and change nothing.

## Idempotency and replay
- Natural key per operation: `(operation, reserveId)`; a bet has at most one settlement. A unique constraint enforces it; the first response is stored with a hash of the canonical payload.
- Replay with the same payload (concurrent, after the response, after restart) returns the **stored response** with `idempotentReplay: true` and moves no money.
- Same key, different payload returns `409 IDEMPOTENCY_CONFLICT` and applies nothing.
- Concurrent duplicates serialise on the unique key (`INSERT ... ON CONFLICT`), never on application memory.

## Out of order
- **Settle before debit:** the bet is charged and settled in one transaction. A later `debit` for it moves no money and returns `200` with `outcome: ALREADY_APPLIED` (contract `OperationResponse`).
- **Settle before reserve** (bet unknown): the event is stored in `inbox_events` (durable, committed before `202 PARKED`). When `reserve` for that `reserveId` is accepted, the inbox is drained in the same transaction chain and applied exactly once.
- **Cancel before reserve:** a tombstone is stored durably and the cancel answers `202 PARKED` (operation `CANCEL`); the late `reserve` is rejected `ALREADY_CANCELLED` and moves no money.
- **Debit before reserve:** parked like settle.
- **Overlap with the reserve:** `reserve`, `debit`, `settle` and `cancel` of one `reserveId` are serialised by a lock on the `reserveId`, whatever `playerId` each request carries. An operation is therefore either seen by the reserve or sees its outcome; none is left parked or tombstoned behind a decided reserve (autonomous decision, see D169).
- **Parked events whose reserve is rejected:** if the reserve that arrives later is **REJECTED** (or the bet never becomes payable), the parked debit/settle for that `reserveId` is moved to `dead_letters` with reason `RESERVE_REJECTED`, in the same transaction as the rejection. It is **never** applied: no charge, no payout on a rejected bet.
- Inbox events not applicable after 24 h move to `dead_letter` and show in the back office.
- **Parked event that does not fit its bet** (debit amount different from the stake, another `playerId`, WON payout above the potential payout): when the reserve is accepted it is moved to `dead_letters` with reason `INVALID_EVENT` and never applied (autonomous decision, see D105).
- **Refused settle** (expired hold, payout above potential, amount or player mismatch): still `409`/`422` and nothing changes (CA-9), but the result and the refusal are kept in `dead_letters` with reason `REFUSED_RESULT`; a corrected settle under the same key is still applied (autonomous decision, see D150).
- **Retry of a dead-lettered key** (any reason): `409 INVALID_STATE` with the reason in the detail, for the same payload and for a corrected one; nothing is stored and no money moves. The stored `202 PARKED` is no longer replayed once the event is dead-lettered (it would claim the event is still pending). A corrected payload is not applied under the used key; the bet can still be cancelled (own key) or expire (autonomous decision, see D120).
- **Operation on a reserve that was rejected** (decision stored, no bet): `409 INVALID_STATE`, nothing parked (autonomous decision, see D105).

## Refusals (autonomous decision, see D105)
- A refused operation changes nothing, not even its idempotency key, so a corrected request with the same `reserveId` can still be applied.
- `422 PAYOUT_EXCEEDS_POTENTIAL`: WON payout above the bet's potential payout (a lower payout is allowed).
- `409 INVALID_STATE`: terminal state, debit amount different from the stake, `playerId` that does not own the bet, debit after a VOID that was never charged.
- `409 RESERVE_EXPIRED`: debit, settle or cancel on an expired hold, also when the TTL has passed and the job has not run yet.
- `400 VALIDATION_FAILED`: LOST or VOID with a payout other than `0.00`.

## Expiry
A reserved bet not debited within `HOLD_TTL` (120 s) is expired by a job that releases the hold (ledger `RELEASE`); the job uses `FOR UPDATE SKIP LOCKED` so several instances can run it. `debit` after expiry returns `409 RESERVE_EXPIRED`.

One replica expires at a time (advisory try-lock), in batches of 25 with a 20 ms pause between them (autonomous decision, see D159). Every replica ticks each 5 s, so when the expirer dies another takes over on its next tick (a hung one is cut off after 10 s idle). A run takes at most 80 batches (2,000 holds), then frees the lock; while its last batch was full the next run starts at once, without waiting for the tick (autonomous decision, see D160). A hold is released within `HOLD_TTL` + 5 s + the backlog of due holds divided by the drain rate. Measured on the test stack with every hold on one event: about 490 holds/s under 1,000 req/s and 820 holds/s idle. Only the release of held funds and liability waits; debit, settle and cancel refuse an expired hold from the TTL on. A shutdown stops the drain after the batch in flight; the next expirer takes the rest.

Known limit: if never-debited holds keep arriving faster than the drain rate, the backlog grows without limit. Their stakes and liability stay held, so the limits reject more bets (it fails closed).

## Durability
Every operation commits to PostgreSQL (`synchronous_commit = on`) before returning 2xx. No in-memory queue holds results. A crash after commit and before the response is safe: the retry hits the stored response. A crash before commit loses nothing the provider was told succeeded.

## Hot path design (p99 < 300 ms at 1,000 req/s)
1. NestJS (Fastify adapter) parses and validates (zod pipe), a guard authenticates (API key, constant-time compare).
2. TypeScript computes pure checks (payout mismatch, odds, selection count) from the cached rule set.
3. One PL/pgSQL function per operation (`wallet_reserve`, `wallet_debit`, `wallet_settle`, `wallet_cancel`) does the atomic part in **one round trip**: idempotent insert, `SELECT ... FOR UPDATE` on the wallet, hard-limit checks against the stored level, event-liability shards, ledger, bet and decision rows, returns jsonb.
4. Locks are held for microseconds; different players never contend; same-player requests queue on the wallet row.
5. Pool sized per replica; load shedding returns `503 OVERLOADED` with `Retry-After` rather than queueing unboundedly.

## Demo price control (T47, D132)

`reserve` refuses a selection of a match this API generates (`M-`/`LM-` event ids) when its market is not on offer now (`MARKET_SUSPENDED`) or its odds / `isLive` differ from what the server offers (`ODDS_CHANGED`). Evaluated with the other pure checks, so the decision is persisted and the hold atomic like any rejection (CA-7). Provider-priced events are not touched.

T47a (D134): the odds must be those of the **selection** named by `Selection.selectionId` (required on demo events); a demo-looking id that is not exactly `LM-01..LM-240` or `M-` + 12 hex digits (any case) is `MARKET_SUSPENDED` and never priced. A demo match is played in **instances**, one per fixture of 12 hours for `LM-` ids (see T67 below) and of 90 minutes for `M-` ids (the live minute follows the clock; each instance draws a fresh timeline). The outcome of a demo match is drawn from the timeline of **one player** (the seed includes the player id), and a live match is shown from the viewing player's timeline (`playerId` query of `GET /v1/demo/match[es]`). A settle closes the demo events of the bet for that player and the instance stored with the bet (`closed_events (player_id, event_id, instance)`, written by `apply_settle` in the settle transaction); `reserve` then rejects that player's legs on a closed event with `EVENT_CLOSED`, decided in its own transaction after taking the player's closing lock, which `settle` takes first too. `POST /v1/demo/matches/{id}/results` takes `{playerId, reserveId}` and returns only the outcome of the selection of that bet, for the instance of `bet.created_at`; no moment comes from the caller (T47b, D137, D138).

T67 (D146): the catalogue is a **fixture schedule**: `LM-01..LM-240` (an id outside it is `MARKET_SUSPENDED`, never priced; autonomous decision, see D161). Slot `n` plays one fixture every 12 hours, kicking off every 3 minutes around the clock, so **at any moment at least 6 matches (in fact 10) are in play**, of different leagues, in the first half, at half time and in the second half; 16 leagues of 30 clubs, a club belongs to one league and one slot, so no club plays twice inside 12 hours. A fixture is one **instance** (from 6 h before its kickoff to 6 h after; minted `M-` ids keep 90-minute instances). A match lasts 30 real minutes on an accelerated clock (10/3 match seconds per real second): `phase` PRE, 1H (13.5 min), HT (3 min), 2H (13.5 min), FT; `live` carries `elapsedSeconds`, `running`, the player's `events` so far (goal, corner, yellow card, red card with minute) and, for 8 s after a goal or a red card, `suspension` while every market has `isSuspended: true` at its last price (a bet on it is `MARKET_SUSPENDED`). Full time stays listed for 2 minutes with the final score and no markets; after that the match is **finished**: not in `GET /v1/demo/matches` (which lists what is in play, just ended, or kicks off within 72 minutes, 24 matches) and never offered. A match has about 4 goals on average (T108, D161), most with one in the second half, and no price pays more than the model says it is worth. Bets open at the upgrade keep the goal model they were priced on. Settlement, per-player timelines and exactly-once are unchanged: the match model and the timeline draws are the same functions of the match id, instance and player.

## Authentication
Provider calls carry `X-Provider-Key`. Rotated through env/secret file. Back office uses operator sessions (spec 004).

## Acceptance criteria
- **CA-1:** Rejected reserve leaves wallet and ledger untouched - `apps/api/test/wallet/rejected-keeps-balance.test.ts`
- **CA-2:** 200 concurrent reserves (one player, same instant) never produce `balance < 0` or exposure above cap - `apps/api/test/concurrency/same-player.test.ts`
- **CA-3:** Same `reserveId` sent 100 times concurrently produces exactly one hold and one decision; replays return the stored response - `apps/api/test/idempotency/reserve-replay.test.ts`
- **CA-4:** Debit/settle/cancel replays (also after the service restarted) move money once - `apps/api/test/idempotency/ops-replay.test.ts`
- **CA-5:** Same key with a different payload returns 409 and changes nothing - `apps/api/test/idempotency/conflict.test.ts`
- **CA-6:** Settle before debit charges and pays exactly once; the late debit is a no-op - `apps/api/test/out-of-order/settle-before-debit.test.ts`
- **CA-7:** Settle/debit before reserve is parked durably and applied exactly once when the reserve arrives; cancel-before-reserve rejects the reserve - `apps/api/test/out-of-order/parked.test.ts`
- **CA-7b:** A parked settle (WON) or debit followed by a **rejected** reserve is dead-lettered and moves no money (balance and ledger unchanged, payout never credited) - `apps/api/test/out-of-order/parked-then-rejected.test.ts`
- **CA-7c:** A debit, settle or cancel with another or an unknown `playerId` that overlaps its reserve is never left behind it: one that arrives during the reserve is refused `409`; one still being stored when the reserve arrives is drained (`INVALID_EVENT`) or rejects it (`ALREADY_CANCELLED`) - `apps/api/test/out-of-order/early-other-player.test.ts`
- **CA-8:** Killing the process while it applies a 20,000 result batch loses and duplicates nothing after restart (reconciliation equals expected) - `loadtest/chaos/crash-mid-batch.test.ts`
- **CA-9:** Invalid transitions return 409 and change nothing - `apps/api/test/wallet/state-machine.test.ts`
- **CA-10:** Expiry releases the hold once, safe with concurrent jobs - `apps/api/test/wallet/expiry.test.ts`
- **CA-11:** Reconciliation `sum(ledger) == wallet` and `held` invariants hold after every test scenario - `apps/api/test/wallet/reconciliation.test.ts`
- **CA-12:** Missing/invalid provider key returns 401, malformed bodies 400 with stable error codes - `apps/api/test/http/validation-auth.test.ts`
- **CA-13:** p99 reserve latency < 300 ms at 1,000 req/s sustained 5 minutes, results saved - `loadtest/k6/src/reserve-1000rps.ts`

## Threats
`docs/threat-model.md` T-01 to T-03, T-05.

## Design notes
- Reserve and debit are separate operations because the provider confirms the charge later; the hold makes the funds unavailable in between.
- Alternative discarded: optimistic locking with retries (starves under same-player bursts); Redis counters (second source of truth for money); event sourcing with an external broker (more moving parts than the 3 days allow, and the DB already gives us the transactional outbox).
