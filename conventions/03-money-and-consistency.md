# Money and consistency (hard rules, disqualifying if broken)

The challenge fails outright on: a duplicated charge, a negative balance, or a broken risk rule seen in review traffic. These rules protect against that.

- **Never use floats for money or odds.** Amounts are integer minor units (`bigint`) or `numeric` in Postgres and decimal strings on the wire; use one decimal library in one module.
- **The database is the arbiter of concurrency**, not in-process locks (there will be several instances). Balance changes happen in one transaction with `SELECT ... FOR UPDATE` on the wallet row, or an atomic conditional `UPDATE ... WHERE balance >= amount`. A `CHECK (balance >= 0)` constraint is the last line of defence.
- **Risk limits are enforced inside the same transaction** that reserves funds (exposure counters locked with the wallet), so concurrent requests of one player cannot both pass.
- **Idempotency everywhere**: every operation has a natural key (`reserveId`, plus operation + id for debit/settle/cancel). Unique constraints enforce it; a replay returns the original response and moves no money. A replay with a different payload is rejected (`409`), never applied.
- **Append-only ledger**: money movements are rows in a ledger table; balance is a cached projection verified by a reconciliation query (`sum(ledger) == balance`). No update/delete on ledger rows.
- **State machine per bet**: `reserved -> debited -> settled | cancelled`, and `reserved -> cancelled | expired`. Invalid transitions are rejected. Out-of-order arrival (settle before debit) is **stored durably** as a pending event and applied when its precondition is met; it is never dropped or applied twice.
- **Durability**: results are written to Postgres (synchronous commit) before the `2xx` is returned; a crash mid-processing must lose nothing. Use a transactional inbox/outbox, not an in-memory queue.
- **Rejected bets leave the balance untouched**: a rejected reserve writes a decision record only, never a ledger row.
- **Tests must prove the guarantees under concurrency and crash**, not only on the happy path (see `conventions/04-testing-and-evidence.md`).
