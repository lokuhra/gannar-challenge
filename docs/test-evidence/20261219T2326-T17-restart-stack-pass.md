# T17 chaos restart-stack: PASS

Run mxv1n93o. k6 `reserve-1000rps` at 880 req/s for 100 s (summary: `20261219T2324-T17-restart-stack-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 77177 requests, failed 22.683%, reserve p99 5144 ms (whole run, outages included), dropped iterations 6530.
Witness: 19900 sends, 2117 calls needed a retry, 86 of them had been applied before their answer was lost (the retry returned the stored response); 481 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"TypeError: fetch failed":5107,"HTTP 503":3308,"TimeoutError: The operation was aborted due to timeout":680}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| restart postgres | 20.0 | 19.5 | 2669 / 6869 | 0.3 | 19.1 | 19.4 | 4441 |
| restart whole stack | 55.0 | 17.9 | 5831 / 10634 | 0.3 | 17.3 | 17.7 | 3228 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 20 | 68 | 28 |
| 21 | 40 | 40 |
| 22 | 41 | 41 |
| 23 | 39 | 39 |
| 24 | 41 | 41 |
| 25 | 61 | 61 |
| 26 | 81 | 81 |
| 27 | 82 | 82 |
| 28 | 80 | 80 |
| 29 | 80 | 80 |
| 30 | 97 | 93 |
| 31 | 117 | 84 |
| 32 | 120 | 63 |
| 33 | 120 | 54 |
| 34 | 121 | 51 |
| 35 | 203 | 132 |
| 36 | 599 | 368 |
| 37 | 1035 | 667 |
| 38 | 1021 | 458 |
| 39 | 806 | 126 |
| 55 | 107 | 65 |
| 56 | 165 | 165 |
| 57 | 217 | 217 |
| 58 | 238 | 238 |
| 59 | 297 | 297 |
| 60 | 311 | 311 |
| 61 | 382 | 382 |
| 62 | 415 | 415 |
| 63 | 449 | 449 |
| 64 | 490 | 490 |
| 65 | 528 | 528 |
| 66 | 563 | 563 |
| 67 | 607 | 607 |
| 68 | 637 | 389 |
| 69 | 326 | 27 |
| 70 | 64 | 6 |
| 71 | 886 | 397 |
| 72 | 1108 | 285 |

## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)

| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue | Postgres active backends by wait |
|---|---|---|---|
| 35 | 0 / 0 / 111 | 301 | cpu 13, LWLock:BufferContent 4, LWLock:WALWrite 2 |
| 36 | 422 / 413 / 709 | 301 | cpu 4, IO:WalSync 1 |
| 37 | 647 / 605 / 514 | 301 | cpu 14, LWLock:WALWrite 11, Lock:extend 3 |
| 38 | 165 / 489 / 223 | 301 | cpu 11, LWLock:WALInsert 8, LWLock:WALWrite 5 |
| 39 | 130 / 101 / 107 | 299 | LWLock:WALWrite 19, cpu 8, LWLock:BufferContent 2 |
| 71 | 146 / 99 / 89 | 301 | cpu 5, Client:ClientRead 3, LWLock:WALWrite 2 |
| 72 | 274 / 295 / 232 | 301 | cpu 9, LWLock:WALWrite 6, LWLock:LockManager 1 |
| 73 | 15 / 10 / 14 | 233 | cpu 11, IO:WalSync 1, LWLock:WALInsert 1 |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
ok   provider: re-sent answered calls get the stored response (idempotentReplay): 481 re-sent, 0 not a replay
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
ok   recovery: every event ends with all requests succeeding within 60 s: restart postgres 19.4 s, restart whole stack 17.7 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
