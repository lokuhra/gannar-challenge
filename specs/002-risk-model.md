# 002 - Risk model

**Status:** Approved (supervisor decision, owner reviews at the end) · **Date:** 2026-12-17 · **Tasks:** T02, T03, T06, T07, T08, T09, T10

## Goal
Control how much the house can lose before accepting a bet and committing funds. Every decision is deterministic, explainable and editable at runtime.

## Model in one paragraph
Two layers. **Hard limits** are absolute caps checked **atomically inside the database transaction** that holds the wallet row, so concurrent requests can never jointly exceed them. A **player risk score** built from behavioural signals maps to a **level**; the level scales the hard limits (multiplier) or blocks the player. Level lives in `player_risk` and the database function reads it under the same lock, so the limit applied is always the stored level at the instant of the decision. Level recomputation runs right after reserve and settle events, in its own transaction after the money transaction committed (documented trade-off: a level change affects the next bet). The lag is not a fixed "one event": requests of one player that run concurrently with the update, or arrive while a failed update is being retried, are decided at the old level. That burst is bounded by the velocity cap of the old level (enforced inside the reserve transaction from the `decisions` rows, never from the risk counters) and by every other hard limit at the old level. The hard limits themselves never depend on the update: they are checked atomically at the level stored at that instant (autonomous decision, see D121).

## Hard limits (rule set v1 defaults; money in USD minor units shown as decimals)

All limits are `base value x level multiplier`; live selections use the lower `live` value where present.

| Reason code | Rule | LOW base | Why |
|---|---|---|---|
| `INSUFFICIENT_FUNDS` | stake > available (balance - held) | n/a | Never go negative |
| `STAKE_BELOW_MIN` | stake < 0.10 | 0.10 | Dust and probing |
| `STAKE_ABOVE_MAX` | stake > max stake | 500.00 (live 250.00) | Caps single-bet loss; live prices move faster so half |
| `PAYOUT_ABOVE_MAX` | potentialPayout > max payout per bet | 50,000.00 | Caps single-bet liability |
| `PLAYER_EXPOSURE_LIMIT` | open (reserved+debited, unsettled) net liability of the player + this bet > cap | 100,000.00 | Limits what one account can win at once |
| `DAILY_LOSS_LIMIT` | the player's net loss of the UTC day + this stake > cap ("Daily net loss limit" below) | 25,000.00 | Bounds what one player loses in a day, which no per-bet or open-bet cap does (T135, D171) |
| `EVENT_LIABILITY_LIMIT` | house net liability on any event in the bet (all its markets together, D130) + this bet > cap | 2,000,000.00 | Limits correlated loss on a single match |
| `VELOCITY_LIMIT` | accepted+attempted bets in the last 10 s > cap | 20 | Bot / burst protection |
| `TOO_MANY_SELECTIONS` | selections > 10 | 10 | Accumulator blow-up |
| `ODDS_OUT_OF_RANGE` | any odds < 1.01 or > 1000.00 | n/a | Bad price data |
| `PAYOUT_MISMATCH` | potentialPayout differs from stake x product(odds) by more than 1 cent | n/a | Provider integrity; prevents under-declared liability |
| `CURRENCY_MISMATCH` | currency differs from the wallet's | n/a | Single currency per wallet |
| `PLAYER_BLOCKED` | level = BLOCKED | n/a | Operator or score block |
| `DUPLICATE_SELECTION` | same event+market twice | n/a | Correlated legs |
| `MARKET_SUSPENDED` | on a match this API generates (`M-`/`LM-` ids): the market is not on offer now (closed by the live play, or unknown) | n/a | A visible outcome cannot be bet on (T47, D132) |
| `ODDS_CHANGED` | on such a match: the odds are not an odds of that market now, or `isLive` is wrong | n/a | The server owns the price; no stale prices, no live bet passed as pre-match (T47, D132) |
| `EVENT_CLOSED` | a leg on a demo event (`LM-`/`M-`) whose current instance this player already settled: they know its outcome (per player, T47b) | n/a | Nothing is bet on a result already known (D134, D137); read in the reserve transaction, serialised with the player's settle (D138) |
| `SAME_EVENT_LEGS` | two markets of one event in one bet | n/a | Correlated legs must not be multiplied as independent: one leg per event (T47a, D134). The same market twice stays `DUPLICATE_SELECTION` |

Net liability of a bet = `potentialPayout - stake`. Event liability charges **the full net liability to every event in the bet** (conservative for accumulators; documented over-estimate).

**Event liability counters (strict, never above the cap by even 1 cent):** rule set v1 uses **K = 1**: one row per event, updated with a conditional `UPDATE ... SET used = used + x WHERE used + x <= cap` inside the reserve transaction (lock held for well under 1 ms in the PL/pgSQL function). Only if T16 measures contention on a hot event is K raised; then shard = hash(reserveId) mod K and the cap of every shard is **`floor(cap / K)`**, so the sum of shard caps can never exceed `cap` (it can reject slightly early, never late). For bets spanning several events, the rows are locked **in ascending `event_id` order** to rule out deadlocks. Release (cancel, expiry, settle) subtracts from the same shard recorded on the bet.

**Justification with numbers** (worst-case loss, detection and false-positive rates on simulated traffic, what changes if each value is higher or lower): [`docs/risk-justification.md`](../docs/risk-justification.md) (T117, D165).

### Daily net loss limit (T135, D171)

```
net loss of today = stakes charged today + stakes on hold - payouts received today
rejected when       net loss of today + stake of the new bet > floor(limit x level multiplier)
```

- **Today** is the UTC calendar day of the database clock, read after the wallet lock. A movement belongs to the day of its ledger row, also when its transaction started before midnight and finished after it (autonomous decision, see D172).
- **One level per decision**: the limit uses the same reading of the player's level as every other limit and as the stored decision.
- **Exactly at the limit is accepted.** A winning day makes the net loss negative, which leaves more room than the limit.
- **Charged today**: every debit made today. **On hold**: every open hold, whatever day it was reserved (it can still be charged).
- **Payouts received today**: the payout of every `WON` settle applied today, the stake inside it included, also for a bet charged on an earlier day (late settle).
- **Cancel or expiry of a hold** frees its stake. **Cancel or `VOID` of a bet charged today** frees it. **Cancel or `VOID` of a bet charged on an earlier day** refunds the money but gives nothing back to today's limit.
- **Top-ups** (demo) do not count: they are not a payout and do not reset the limit.
- A rejection by this limit is recorded like any other, does not count for `LIMIT_PROBING` (a player who has lost the day's amount is not searching for a cap) and does count for `HIGH_REJECT_RATIO`.
- The limit is `limits.dailyNetLoss` of the rule set (`live` optional, never higher), editable and versioned like the others. A rule set without it applies 25,000.00.
- Enforced in `wallet_reserve` under the wallet lock, from `player_daily_loss`, a counter per player and day that a trigger keeps from the ledger.

## Player risk score and levels

Score = min(100, sum of signal points). Signals are computed from rolling counters on `player_risk` (EWMA and fixed windows), never from a full scan.

| Signal | Condition (v1) | Points | Rationale |
|---|---|---|---|
| `STAKE_SPIKE` | stake >= 5x player EWMA stake (>= 5 bets history) / >= 10x | 20 / 35 | Sudden escalation, chasing losses or account takeover |
| `SHARP_PROFIT` | profit ratio over last 50 settled bets >= 0.5 / >= 1.0 (>= 20 settled) | 25 / 40 | Consistent winner, informed or arbitrage player |
| `LIVE_HEAVY` | live share of last 50 bets >= 0.8 (>= 10 bets) | 10 | Latency-arbitrage profile |
| `BURST_CADENCE` | >= 10 / >= 20 bets in 10 s | 15 / 30 | Bot-like automation |
| `LIMIT_PROBING` | >= 3 limit rejections in 5 min | 20 | Testing where the cap is |
| `LONGSHOT_ACCA` | share of bets with combined odds >= 50 in last 50 >= 0.5 (>= 10 bets) | 10 | Exposure concentrated in tail payouts |
| `HIGH_REJECT_RATIO` | rejected / requests >= 0.5 in last 20 (>= 10 requests) | 10 | Persistent limit pushing |

| Level | Score | Limit multiplier |
|---|---|---|
| LOW | 0-24 | 1.0 |
| MEDIUM | 25-49 | 0.5 |
| HIGH | 50-74 | 0.2 |
| BLOCKED | >= 75 or operator override | 0 (all bets rejected) |

Escalation is immediate; **de-escalation only after a 15 minute cool-down below the threshold** (stops flapping and probing). An operator can set an override level with a reason (audited). "Does this player represent risk" = level != LOW.

Signal and level details (autonomous decision, see D111):
- Counters are updated after each fresh reserve decision (accepted or rejected) and each applied WON/LOST settle, in their own transaction under the `player_risk` row lock, after the money transaction committed. A failed update is retried (3 attempts, 25 ms and 100 ms apart; each attempt is one transaction, so a failed one leaves nothing); only an update that still fails, or one lost to a crash between the two transactions, leaves that event out of the counters, which delays a level change and never touches a hard limit (see the model paragraph and D121).
- STAKE_SPIKE compares the stake with the EWMA (alpha 0.1, integer cents) of the player's earlier requested stakes. LIVE_HEAVY and LONGSHOT_ACCA use the last 50 requests, HIGH_REJECT_RATIO the last 20; a `PLAYER_BLOCKED` rejection does not count as a rejection. VOID settlements do not count for SHARP_PROFIT (profit ratio = (payouts - stakes) / stakes).
- LIMIT_PROBING counts rejections by `STAKE_BELOW_MIN`, `STAKE_ABOVE_MAX`, `PAYOUT_ABOVE_MAX`, `PLAYER_EXPOSURE_LIMIT`, `EVENT_LIABILITY_LIMIT`, `VELOCITY_LIMIT` or `TOO_MANY_SELECTIONS`. Window bounds are exclusive.
- The cool-down starts at the first event that observes the score level below the stored level and ends at the first event at least `deEscalationCooldownSeconds` later; the level then drops straight to the score level. Every level change is written to `player_level_history`.
- The override is set or cleared (level null) by the `operator` role with a 5-500 character reason; `rule_audit` gets `LEVEL_OVERRIDE_SET`/`LEVEL_OVERRIDE_CLEARED` with the before/after override level. Each decision stores the score and signals stored for the player when it was taken.

## Runtime editing
- A **rule set** is an immutable, versioned JSON document (base limits per rule, live overrides, multipliers, thresholds and points). The operator publishes a new version with a mandatory reason; the old version stays queryable. `rule_audit` is append-only (who, when, old, new, reason, diff).
- API instances cache the active version in memory and refresh on Postgres `LISTEN/NOTIFY` plus a 5 s poll fallback. Each decision stores the rule-set version it used.
- Values are validated (ranges, monotonic multipliers, `LOW >= MEDIUM >= HIGH`); invalid versions are rejected with field errors.
- Validation details (autonomous decision, see D109): level thresholds strictly ordered `MEDIUM < HIGH < BLOCKED`; `LOW > 0`; multipliers with at most 4 decimals; a `live` value never looser than its `base`; `minStake <= maxStake`, `minOdds < maxOdds`, `maxSelections <= 50`; signal tiers with ascending thresholds and non-decreasing points; `holdTtlSeconds <= 3600`, `deEscalationCooldownSeconds <= 86400`; a set identical to the active one is refused. `eventLiabilityShards` cannot change at runtime (counters already in their shards could make the sum of shards pass the cap, CA-3); changing K needs a data migration. With K > 1 the event-liability cap (base, or live as applied) cannot be lowered at runtime either: a shard filled under the old cap keeps up to `floor(old / K)` while the others fill up to `floor(new / K)`, so their sum could pass the new cap; raising it, or lowering it with K = 1, is allowed (autonomous decision, see D122).
- Publishing is restricted to the `operator` role (deny by default). A publication whose `baseVersion` is no longer the newest is refused (`409 RULESET_STALE`); concurrent publications from the same base: exactly one wins. The NOTIFY is sent by an `AFTER INSERT` trigger on `rule_sets`, so it is delivered only at commit (autonomous decision, see D109).

## Decision explanation (persisted for every reserve)
`decisions` row: `decisionId, reserveId, playerId, decision, reasonCodes[], riskLevel, score, signals[{code, value, threshold, points}], limitChecks[{code, value, limit, passed}], ruleSetVersion, requestCountForPlayer, timings{parseMs, riskMs, dbMs, totalMs}, createdAt`. The back office renders it per bet; the same JSON goes to the structured log line. The `PAYOUT_MISMATCH` limit is the exact expected payout as a decimal string, which can be larger than the largest Money (a long-odds accumulator); the bet is then rejected, never answered with a server error (autonomous decision, see D123).

## Acceptance criteria
- **CA-1:** Every hard-limit reason code above rejects exactly when its condition holds and passes when it does not (boundary values) - `apps/api/test/risk/hard-limits.test.ts`
- **CA-2:** `reserve` for N concurrent bets of one player never lets `sum(open exposure)` exceed the cap, nor balance go negative - `apps/api/test/concurrency/same-player.test.ts`
- **CA-3:** Event liability never exceeds the cap, **not even by 1 cent**, under concurrent bets on one event, with K = 1 and with K > 1 (sum of shards <= cap) - `apps/api/test/concurrency/event-liability.test.ts`
- **CA-3b:** Concurrent multi-event bets touching the same events in different orders never deadlock - `apps/api/test/concurrency/multi-event-locks.test.ts`
- **CA-4:** Each signal contributes exactly its points at its thresholds; score maps to the right level; multipliers scale limits - `apps/api/test/risk/signals.test.ts`
- **CA-5:** De-escalation obeys the 15 minute cool-down; escalation is immediate - `apps/api/test/risk/levels.test.ts`
- **CA-6:** Publishing a rule set changes decisions of the next request without restart, on every instance; version and reason are audited; invalid sets rejected - `apps/api/test/rules/runtime-rules.test.ts`
- **CA-7:** A rejected reserve writes a decision with reason codes, signal values and limits compared, and no ledger row - `apps/api/test/wallet/decision-explanation.test.ts` (path changed: autonomous decision, see D103)
- **CA-8:** Operator override level takes effect on the next bet and is audited - `apps/api/test/rules/override.test.ts`
- **CA-9:** The net loss of the UTC day plus the new stake never exceeds the daily limit of the level, also under concurrent bets of one player; cancel, void, expiry, late settle and top-up count as above - `apps/api/test/wallet/daily-loss.test.ts`

## Threats
See `docs/threat-model.md` (T-01 race to exceed limits, T-04 rule tampering).

## Design notes
Why hard limits in SQL and score in TypeScript: the part that must be exactly-once and race-free is small, arithmetic and per-row, which the database does best under a lock; the scoring is evolving business logic that is easier to test and change in TypeScript. Alternatives considered and discarded: all-in-SQL (hard to test/iterate), all-in-memory with in-process locks (wrong with several instances), a distributed lock in Redis (extra failure domain, no atomicity with the ledger).
