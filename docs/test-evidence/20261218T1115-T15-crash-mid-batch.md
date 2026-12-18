# T15 - crash mid-batch with 20,000 results (spec 003 CA-8)

Command: `node loadtest/chaos/crash-mid-batch.ts` on the T14 stack (Postgres 17, 3 API replicas, Caddy). Raw runs: `20261218T1115-T15-crash-mid-batch-pass.txt` (green), `20261218T1113-T15-crash-mid-batch-red-FAIL.txt` (`--naive`), harness tests `20261218T1115-T15-harness-pass.txt`.

## Run (green)
- Setup: 4,000 players, 20,000 bets reserved (1,613/s), 14,000 charged (2,205/s), hold TTL 900 s (D116).
- Batch: 20,000 settles + 6,000 late debits in 58.3 s (343 settles/s); 30% of the settles came before their debit (implicit debit, D008).
- Kills: all 3 API replicas SIGKILLed after 5,003 settles (back in 9.6 s); Postgres SIGKILLed after 12,000 settles (back in 10.1 s, crash recovery).
- 2,467 sends got no answer (2,210 HTTP 503 and 18 HTTP 502 from Caddy, 239 HTTP 500 from the API while Postgres was down). Nothing was retried during the batch.
- Replay with the same keys and payloads: 2,467 unanswered + 1,734 answered calls from the 2 s before each kill. One round, 0 left unanswered. 1 call had been applied before its answer was lost; its replay got the stored response.

## Verdict (all ok)
Every call answered, none refused, all 1,734 re-sends answered `idempotentReplay: true`. The API's reconciliation is clean. Every wallet equals opening + ledger, with no negative balance. Each bet has one ledger row per kind. All 20,000 bets are settled with the provider's result (WON 9,252, LOST 10,044, VOID 704). Payouts are 41,535.30, as expected, with 0 bets off. There are 20,000 stored SETTLE answers and 20,000 DEBIT answers. Exposure, holds and event liability are back to 0, and nothing is parked or dead-lettered. The two-sided check passes: 0 of 4,000 players differ, and the wallets total 403,046.30, exactly the provider's expectation.

## Red (`--naive`: wallet_settle without the idempotency claim and the terminal-state guard)
613 bets were paid twice: payouts were 44,308.86 instead of 41,535.30, and 582 of 4,000 players hold more than the provider expects. There are 0 stored SETTLE answers, and 1,335 re-sends were not replays. **The API's own reconciliation still says OK** because the ledger and the wallets agree with each other. Only the exactly-once checks and the two-sided reconciliation catch the duplicates, which is why the verdict uses all three.

## What it proves
- A SIGKILL of every API replica, and separately of Postgres, during a 20,000-result batch loses nothing and duplicates nothing once the provider re-sends the unanswered calls with the same idempotency keys.
- Re-sending calls that were already answered (at-least-once from a checkpoint) moves no money.
- Results that arrive before the debit (implicit debit) and late debits (`ALREADY_APPLIED`) survive both crashes.

## What it does not prove
- **Commit/answer gap:** a commit that succeeded but whose answer was lost happened only once (the window is milliseconds). The in-memory harness test covers that case on purpose (`crash-mid-batch.test.ts`).
- **Host failure:** a host power loss (OS page cache lost) is not covered. Postgres was killed as a process and kept `synchronous_commit = on`.
- **Single replica down:** one replica down while the others serve is not tested here. That is T17, under load.
- **Throughput:** the 1,000 req/s target is not measured here (T16/T18). The batch ran at about 450 req/s (settles plus late debits).
