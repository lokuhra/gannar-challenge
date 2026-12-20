# T17 chaos restart-stack: PASS

Run mxw97ywb. k6 `reserve-1000rps` at 880 req/s for 100 s (summary: `20261220T1943-T17-restart-stack-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 74656 requests, failed 27.647%, reserve p99 5016 ms (whole run, outages included), dropped iterations 8247.
Witness: 21442 sends, 2575 calls needed a retry, 104 of them had been applied before their answer was lost (the retry returned the stored response); 479 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"TypeError: fetch failed":4903,"HTTP 503":3710,"TimeoutError: The operation was aborted due to timeout":1429}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| restart postgres | 20.0 | 24.3 | 4374 / 8573 | 0.3 | 25.9 | 26.1 | 4348 |
| restart whole stack | 55.0 | 17.6 | 5668 / 10472 | 0.3 | 17.1 | 17.4 | 3067 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 20 | 65 | 32 |
| 21 | 40 | 40 |
| 22 | 39 | 39 |
| 23 | 40 | 40 |
| 24 | 41 | 41 |
| 25 | 64 | 64 |
| 26 | 82 | 82 |
| 27 | 78 | 78 |
| 28 | 81 | 81 |
| 29 | 80 | 80 |
| 30 | 96 | 96 |
| 31 | 122 | 122 |
| 32 | 121 | 121 |
| 33 | 115 | 115 |
| 34 | 120 | 120 |
| 35 | 123 | 123 |
| 36 | 160 | 160 |
| 37 | 160 | 158 |
| 38 | 159 | 125 |
| 39 | 165 | 105 |
| 40 | 154 | 85 |
| 41 | 172 | 89 |
| 42 | 449 | 312 |
| 43 | 1013 | 572 |
| 44 | 1532 | 943 |
| 45 | 1448 | 529 |
| 46 | 697 | 22 |
| 55 | 107 | 74 |
| 56 | 173 | 173 |
| 57 | 209 | 209 |
| 58 | 252 | 252 |
| 59 | 291 | 291 |
| 60 | 325 | 325 |
| 61 | 376 | 376 |
| 62 | 403 | 403 |
| 63 | 445 | 445 |
| 64 | 502 | 502 |
| 65 | 527 | 527 |
| 66 | 563 | 563 |
| 67 | 602 | 602 |
| 68 | 585 | 217 |
| 69 | 167 | 21 |
| 70 | 233 | 117 |
| 71 | 1249 | 452 |
| 72 | 686 | 119 |

## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)

| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue | Postgres active backends by wait |
|---|---|---|---|
| 42 | 389 / 598 / 370 | 301 | LWLock:WALWrite 10, cpu 5, IO:WalSync 1 |
| 43 | 0 / 220 / 164 | 301 | cpu 12, LWLock:LockManager 2, IO:WalSync 1 |
| 44 | 1242 / 691 / 891 | 301 | cpu 6, LWLock:WALWrite 5, IPC:ProcarrayGroupUpdate 4 |
| 45 | 340 / 177 / 379 | 301 | cpu 9, LWLock:BufferContent 5, LWLock:WALWrite 4 |
| 46 | 19 / 17 / 42 | 270 | cpu 11, LWLock:WALInsert 9, LWLock:WALWrite 8 |
| 70 | 2 / 3 / 21 | 301 | LWLock:WALWrite 2, cpu 1, IO:WalSync 1 |
| 71 | 263 / 264 / 326 | 299 | LWLock:WALInsert 13, LWLock:BufferContent 9, cpu 7 |
| 72 | 169 / 151 / 135 | 301 | LWLock:WALInsert 19, cpu 13, LWLock:BufferContent 5 |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
ok   provider: re-sent answered calls get the stored response (idempotentReplay): 479 re-sent, 0 not a replay
ok   server reconciliation (GET /v1/backoffice/reconciliation) is clean: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}
ok   wallet: balance = opening + sum(ledger), held = sum(ledger holds): 0 of 950 wallets off the ledger
ok   wallet: no negative balance, held or available: 0 negative
ok   wallet: no money movement applied twice (one ledger row per bet and kind): 0 duplicated (bet, kind) pairs
ok   wallet: every bet settled once with the provider result: open 0, settled {"WON":1760,"LOST":1882,"VOID":158}, expected WON 1760 LOST 1882 VOID 158
ok   wallet: payouts paid exactly once (sum and per bet): paid 7833.13, expected 7833.13, 0 bets off
ok   wallet: one stored answer per operation key (SETTLE and DEBIT): SETTLE 3800, DEBIT 3800, expected 3800 each
ok   liability: player exposure, holds and event liability back to zero: 0 wallets with exposure or holds, event liability 0.00
ok   risk counters: no event left in the outbox, every reserve and every WON/LOST settle counted once: pending 0, reserves counted 3800 of 3800, settles counted 3642 of 3642
ok   nothing parked or dead-lettered: 0 rows
ok   two-sided: every wallet equals the provider expectation and holds nothing: 0 of 950 players differ; total expected 95536.13, wallets 95536.13
ok   global: no wallet negative (balance, held, available, exposure), k6 players included: 0 of 8855 wallets
ok   global: every wallet equals opening + its ledger, k6 players included: 0 of 8855 wallets off the ledger
ok   global: no money movement applied twice (one ledger row per bet and kind, all bets): 0 duplicated (bet, kind) pairs
ok   recovery: every event ends with all requests succeeding within 60 s: restart postgres 26.1 s, restart whole stack 17.4 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
