# T17 chaos restart-stack: PASS

Run mxt0xoz7. k6 `reserve-1000rps` at 880 req/s for 100 s (summary: `20261218T1328-T17-restart-stack-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 78948 requests, failed 21.512%, reserve p99 5018 ms (whole run, outages included), dropped iterations 5190.
Witness: 20582 sends, 2026 calls needed a retry, 25 of them had been applied before their answer was lost (the retry returned the stored response); 498 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"TypeError: fetch failed":5660,"HTTP 503":4106,"TimeoutError: The operation was aborted due to timeout":341}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| restart postgres | 20.0 | 12.8 | 1536 / 5735 | 0.3 | 14.4 | 14.7 | 3474 |
| restart whole stack | 55.0 | 18.3 | 7646 / 12449 | 0.3 | 19.5 | 19.8 | 2733 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 20 | 64 | 28 |
| 21 | 40 | 40 |
| 22 | 41 | 41 |
| 23 | 39 | 39 |
| 24 | 40 | 40 |
| 25 | 64 | 64 |
| 26 | 81 | 81 |
| 27 | 79 | 71 |
| 28 | 82 | 54 |
| 29 | 78 | 58 |
| 30 | 94 | 65 |
| 31 | 171 | 113 |
| 32 | 897 | 464 |
| 33 | 833 | 294 |
| 34 | 668 | 84 |
| 55 | 95 | 55 |
| 56 | 156 | 156 |
| 57 | 169 | 169 |
| 58 | 259 | 259 |
| 59 | 287 | 287 |
| 60 | 345 | 345 |
| 61 | 360 | 360 |
| 62 | 405 | 405 |
| 63 | 432 | 432 |
| 64 | 487 | 487 |
| 65 | 514 | 514 |
| 66 | 569 | 569 |
| 67 | 592 | 592 |
| 68 | 654 | 654 |
| 69 | 656 | 509 |
| 70 | 347 | 218 |
| 71 | 75 | 60 |
| 72 | 1377 | 914 |
| 73 | 1349 | 575 |
| 74 | 725 | 86 |

## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)

| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue | Postgres active backends by wait |
|---|---|---|---|
| 31 | 58 / 23 / 4 | 101 | cpu 20, LWLock:LockManager 10, LWLock:WALWrite 7 |
| 32 | 0 / 441 / 411 | 101 | cpu 4, LWLock:WALWrite 3, IO:WalSync 1 |
| 33 | 952 / 604 / 584 | 101 | LWLock:WALWrite 40, cpu 3, Lock:transactionid 1 |
| 34 | 90 / 81 / 303 | 90 | cpu 11, LWLock:WALWrite 11, LWLock:BufferContent 9 |
| 72 | 511 / 405 / 492 | 102 | LWLock:WALInsert 24, cpu 10, LWLock:WALWrite 2 |
| 73 | 421 / 441 / 460 | 101 | LWLock:WALWrite 12, cpu 4, LWLock:ProcArray 2 |
| 74 | 156 / 132 / 140 | 99 | LWLock:WALWrite 24, cpu 8, Client:ClientRead 3 |
| 75 | 18 / 6 / 7 | 96 | LWLock:WALWrite 54, Lock:transactionid 2, IO:WalSync 1 |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
ok   provider: re-sent answered calls get the stored response (idempotentReplay): 498 re-sent, 0 not a replay
ok   server reconciliation (GET /v1/backoffice/reconciliation) is clean: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}
ok   wallet: balance = opening + sum(ledger), held = sum(ledger holds): 0 of 950 wallets off the ledger
ok   wallet: no negative balance, held or available: 0 negative
ok   wallet: no money movement applied twice (one ledger row per bet and kind): 0 duplicated (bet, kind) pairs
ok   wallet: every bet settled once with the provider result: open 0, settled {"WON":1760,"LOST":1882,"VOID":158}, expected WON 1760 LOST 1882 VOID 158
ok   wallet: payouts paid exactly once (sum and per bet): paid 7833.13, expected 7833.13, 0 bets off
ok   wallet: one stored answer per operation key (SETTLE and DEBIT): SETTLE 3800, DEBIT 3800, expected 3800 each
ok   liability: player exposure, holds and event liability back to zero: 0 wallets with exposure or holds, event liability 0.00
ok   nothing parked or dead-lettered: 0 rows
ok   two-sided: every wallet equals the provider expectation and holds nothing: 0 of 950 players differ; total expected 95536.13, wallets 95536.13
ok   global: no wallet negative (balance, held, available, exposure), k6 players included: 0 of 5900 wallets
ok   global: every wallet equals opening + its ledger, k6 players included: 0 of 5900 wallets off the ledger
ok   global: no money movement applied twice (one ledger row per bet and kind, all bets): 0 duplicated (bet, kind) pairs
ok   recovery: every event ends with all requests succeeding within 60 s: restart postgres 14.7 s, restart whole stack 19.8 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
