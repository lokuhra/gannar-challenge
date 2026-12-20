# T131: adversarial review of T127 (commit 7f79a94, D168)

**Verdict: GO.** No path found to a broken limit, a double or lost liability movement, a negative value, a duplicated charge, a new deadlock, or a different reject reason or stored decision. No blocking finding.

Scope: `apps/api/db/migrations/1766016006000_liability-single-wait.sql`, `apps/api/test/concurrency/liability-single-wait.test.ts`, D168, read with `git show`. This is a static review: nothing was run (lane A was using the machine). Test results quoted below are lane A's saved evidence in commit 7f79a94.

## Old and new `reserve_event_liability`, line by line

The previous definition is in `1766016000200_wallet-reserve.sql`; no later migration replaces or alters it.

| Part | Change |
|---|---|
| Signature, `OUT` columns, language, volatility, security | None. `CREATE OR REPLACE` keeps the grants; the old function had no `SET` or `SECURITY` clause to lose |
| `INSERT` | Adds `WHERE NOT EXISTS (...)`; the source is aliased `e(event_id)`. `ORDER BY` and `ON CONFLICT DO NOTHING` kept |
| `SELECT ... ORDER BY event_id FOR UPDATE`, `max(used)` | None |
| Cap comparison and early return | None |
| Conditional `UPDATE`, row count check, exception | None |

The `Down` section restores the old body (only its one comment is missing).

## Attack paths checked

| Path | Result |
|---|---|
| Limit exceeded under concurrency | No. The cap is still decided on values re-read under the row locks (`wallet_reserve` is one autocommit statement at READ COMMITTED), with the conditional `UPDATE` behind it |
| `NOT EXISTS` is stale | Safe both ways. "Missing" but committed meanwhile: `ON CONFLICT` skips it and `FOR UPDATE`, a later statement, sees it. "Exists": it is committed or our own, and no product code deletes counter rows. A missing row would still raise at the row count check, never skip the cap |
| Two first bets on a new event | Same as before: both insert in ascending order, the second waits on the speculative insert |
| Double count, lost release, negative value, duplicated charge | No. Idempotency, `close_bet_liability`, expiry, settle, cancel and `CHECK (used >= 0)` are untouched |
| Deadlock, reserve against reserve | No new cycle. A row newly inserted by one transaction is invisible to the others, so another reserve needing it tries to insert it first, before it holds any row lock on those events |
| Deadlock against expiry, settle, cancel | No. They only lock rows that already exist, in `(event_id, shard)` order, and never insert |
| K = 8 shards, rule change | A reserve touches one shard; a new shard row takes the missing-row path as before; K still changes only through the ops script |
| Reject reason, stored decision | Same inputs to `highest_used` and `is_applied`, so same `LimitCheck` and reason |
| Migration while old replicas serve | Safe. Same signature and lock order, so old and new bodies can run side by side; `deploy.sh` also stops the api replicas before `migrate`. File name sorts after `1766016005000`; no other branch adds a later one |
| Test would pass without the fix | No. `*-T127-single-wait-red-FAIL.txt` fails on the intended assertion (the old `INSERT` waits on `LK-B` holding nothing on `LK-A`); `*-T127-single-wait-pass.txt` passes |

## Findings (none blocking)

| ID | Severity | Finding |
|---|---|---|
| F1 | Low (performance) | A bet on several events now more often holds a lower event's row lock while it queues for a busier higher one: the old `INSERT` often did that waiting before any row lock. Other bets on the lower event then wait behind the busy one. The old code could already do this at `FOR UPDATE`, so there is no correctness or deadlock effect. The load scenarios that measured the fix (`hot-event`) use one event, so a parlay on a hot event is not measured |
| F2 | Low (performance, not verified) | The `NOT EXISTS` anti-join depends on the planner using the primary key. A cached plan built while the table is tiny could scan it until autoanalyze invalidates the plan. Money is not affected. An `EXPLAIN` of the generic plan on a filled table would settle it |
| F3 | Info | The new test only covers rows that already exist. The missing-row path is left to the existing concurrency tests, which passed (`*-T127-money-concurrency-crash-pass.txt`, `*-T127-test-api-pass.txt`); no new test mixes an existing and a new event |
| F4 | Info | Once applied in production, the deploy guard refuses any older tree; reverting needs a forward migration. The end-to-end gain is not proven yet (D168 says so: the control run without expiry still fails), so the full `all` run on a quiet machine remains the decision point |
| F5 | Info | The red run also reports an unhandled `Connection terminated`, probably from teardown after the failed assertion (not investigated). The green run does not show it |
