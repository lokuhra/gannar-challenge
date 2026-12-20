# T132: adversarial review of T129 (commit 9f79a12, D169)

**Verdict: GO.** No path found to a new deadlock, a duplicated charge or payout, a negative balance, a bypassed limit, an event left behind a decided reserve, or a changed replay answer. No blocking finding. F1 is low and worth a follow-up migration.

Scope: migration `1766016007000_reserve-id-lock.sql`, `apps/api/test/out-of-order/early-other-player.test.ts`, D169, spec 003 CA-7c, against every money function as finally defined at that commit. This is a static review: nothing was run. Test results quoted here are lane A's saved evidence in 9f79a12. Statements about PostgreSQL behaviour (grants, plan invalidation) come from its documented semantics and were not checked on a server.

## Functions as finally defined, and their lock order

| Entry point | Chain | Locks, in order |
|---|---|---|
| Reserve | `wallet_reserve` -> `wallet_reserve_core` (new) -> `wallet_reserve_closing` -> `decide_reserve`, `drain_inbox` | reserveId -> player closing (demo event) -> operations key -> wallet -> `event_liability` ascending -> inbox rows -> bet |
| Debit | `wallet_debit` (new) -> `decide_debit` | reserveId -> operations key -> wallet -> bet |
| Cancel | `wallet_cancel` (new) -> `decide_cancel` | reserveId -> operations key -> wallet -> bet -> `event_liability` ascending |
| Settle | `wallet_settle` -> `wallet_settle_core` (replaced) -> `decide_settle` | reserveId -> player closing -> operations key -> wallet -> bet -> `event_liability` ascending |
| Hold expiry | `wallet_expire_holds` | bet and wallet `SKIP LOCKED` -> `event_liability` ascending |
| Inbox expiry | `wallet_expire_inbox` | inbox rows `SKIP LOCKED` -> dead letter key |
| Top-up | `demo_topup` | wallet |
| Player creation, risk updates, rule publication, demo reset, shard script | no wallet or bet lock of an existing player together with a money lock | none of the above in conflict |

The order stated in the migration and in D169 matches the code.

## Attack paths checked

| Path | Result |
|---|---|
| Deadlock through the new lock | No. Each transaction takes exactly one reserveId lock and takes it first, so a waiter for it holds nothing. `drain_inbox` calls `apply_debit` and `apply_settle`, not the locked entry points. No API code puts two wallet calls in one transaction |
| Reserve against settle of one player (closing lock) | No cycle: both hold their own reserveId lock before asking for the closing lock, and no holder of the closing lock asks for a reserveId lock |
| Expiry or top-up against an operation | They take no reserveId lock, create no bet and park nothing. Their order against the others is unchanged |
| A wallet or bet taken without the reserveId lock | Only expiry and top-up, as above. Neither can race the early-operation window |
| Seeing the other side after the wait | Yes. The callers run one autocommit statement at READ COMMITTED, and each statement inside the function takes a new snapshot, so `decisions`, `bets`, `tombstones` and `inbox_events` are read after the previous holder committed |
| Collision with `'closing:'` or 4071219 | Negligible. All are single `bigint` keys in one space; a 64-bit collision by chance is not a practical risk. See F4 |
| Replay and idempotency answers | Unchanged: the claim functions and their bodies are untouched. A replay of debit, settle or cancel now waits for an operation in flight on the same reserveId, then answers the same. The intended change: an operation with another or an unknown `playerId` that overlaps its reserve now answers `409` instead of `202 PARKED` |
| Pool exhaustion under retries | No material change. Waiters are only calls with the same reserveId; before, duplicates already waited on the operations primary key and other operations on the wallet lock, each holding a connection. There is no `lock_timeout` before or after |
| Migration while old replicas serve | The functions live in the database, so old and new replicas call the same new ones after the commit. Only a call already running at commit time finishes on the unlocked body, which is the old race and no worse. The BOSGAME deploy stops the API replicas before migrating anyway |
| Tests that would pass without the fix | None of the 12: the red run failed 12 of 12 (`*-T129-early-other-player-red-FAIL.txt`), with `PARKED` for `REJECTED`, a pending event left and `ACCEPTED` for `REJECTED`. Removing the lock from any one of the four entry points would leave at least one case failing |

## Findings

### F1 - Low: the new functions are executable by the back-office role

Migration `1766016002000` runs `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC`. In PostgreSQL a per-schema default-privilege `REVOKE` cannot remove the built-in grant to `PUBLIC`, so a function created later is executable by everyone. `wallet_debit`, `wallet_cancel`, `wallet_reserve_core` and `lock_reserve_id` are new objects, so `gannar_backoffice` can execute them. The functions they replace had `EXECUTE` revoked, and the renamed bodies (`decide_debit`, `decide_cancel`, `wallet_reserve_closing`) keep that.

No money can move: the functions are `SECURITY INVOKER`, the inner call is denied and the role has no write on money tables. `backoffice-role.test.ts` still passes because the inner denial is the same `42501`, so it does not detect this.

The cause predates T129: `wallet_reserve` and `wallet_settle` of `1766016002100`, and `demo_topup`, are in the same position by the same rule.

Suggested fix (lane A): a migration that revokes `EXECUTE` from `PUBLIC` on those functions (`gannar_app` has its grant by name), a global `ALTER DEFAULT PRIVILEGES ... REVOKE` without `IN SCHEMA`, and a test with `has_function_privilege` for the back-office role. Confirm first on a server with that query.

### F2 - Low: no test of the lock order with the closing lock

The new test uses no demo event, so reserve and settle never meet on the player closing lock. A later change that took the closing lock before the reserveId lock would create a real cycle and no test of this task would fail. A concurrent reserve and settle of one player on demo events, repeated, would cover it.

### F3 - Info: cancel-before-reserve and parked events still ignore `playerId`

Not changed by T129 and only reachable if the provider sends a wrong `playerId`. An early cancel with another player rejects the owner's reserve (`ALREADY_CANCELLED`). An early debit with another player is dead-lettered `INVALID_EVENT` when the reserve is accepted, and the owner's later debit under the same key is then refused `409` (D120), so the bet is never charged and its hold expires.

### F4 - Info: advisory key space

`hashtextextended` is not a cryptographic hash and `reserveId` comes from the provider. A deliberate collision between a `reserve:` and a `closing:` key could order two locks the wrong way; PostgreSQL would detect the deadlock and abort one transaction, with no money effect. Using the two-key form with a namespace per kind would remove it. Not worth a migration on its own.
