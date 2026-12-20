# T17 chaos restart-stack: PASS

Run mxv8oxgj. k6 `reserve-1000rps` at 880 req/s for 100 s (summary: `20261220T0241-T17-restart-stack-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 78459 requests, failed 22.532%, reserve p99 5014 ms (whole run, outages included), dropped iterations 5421.
Witness: 18878 sends, 1501 calls needed a retry, 59 of them had been applied before their answer was lost (the retry returned the stored response); 480 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"TypeError: fetch failed":4794,"HTTP 503":2042,"TimeoutError: The operation was aborted due to timeout":642}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| restart postgres | 20.0 | 17.6 | 2589 / 6790 | 0.3 | 18.4 | 18.6 | 4019 |
| restart whole stack | 55.0 | 17.4 | 4889 / 9691 | 0.3 | 16.7 | 17.0 | 3638 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 20 | 104 | 73 |
| 21 | 84 | 84 |
| 22 | 151 | 151 |
| 23 | 177 | 177 |
| 24 | 67 | 67 |
| 25 | 41 | 41 |
| 26 | 81 | 81 |
| 27 | 45 | 45 |
| 28 | 67 | 67 |
| 29 | 122 | 122 |
| 30 | 112 | 112 |
| 31 | 112 | 104 |
| 32 | 91 | 57 |
| 33 | 96 | 47 |
| 34 | 127 | 76 |
| 35 | 171 | 111 |
| 36 | 787 | 553 |
| 37 | 1111 | 478 |
| 38 | 1008 | 143 |
| 55 | 104 | 72 |
| 56 | 170 | 170 |
| 57 | 221 | 221 |
| 58 | 250 | 250 |
| 59 | 285 | 285 |
| 60 | 324 | 324 |
| 61 | 379 | 379 |
| 62 | 402 | 402 |
| 63 | 447 | 447 |
| 64 | 496 | 496 |
| 65 | 517 | 517 |
| 66 | 570 | 570 |
| 67 | 611 | 611 |
| 68 | 521 | 63 |
| 69 | 120 | 5 |
| 70 | 434 | 7 |
| 71 | 582 | 70 |

## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)

| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue | Postgres active backends by wait |
|---|---|---|---|
| 21 | 240 / 0 / 0 | 302 |  |
| 22 | 868 / 0 / 0 | 301 |  |
| 23 | 767 / 0 / 0 | 304 |  |
| 35 | 70 / 0 / 0 | 301 |  |
| 36 | 0 / 331 / 336 | 301 | cpu 4, Client:ClientRead 2 |
| 37 | 1283 / 805 / 819 | 301 | LWLock:WALWrite 9, cpu 8, Client:ClientRead 3 |
| 38 | 126 / 94 / 94 | 295 | cpu 8, Client:ClientRead 3, LWLock:WALInsert 2 |
| 71 | 3 / 78 / 9 | 301 | cpu 7, LWLock:WALWrite 2, Client:ClientRead 1 |
| 72 | 18 / 57 / 59 | 294 | LWLock:BufferContent 12, LWLock:WALWrite 12, cpu 8 |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
ok   provider: re-sent answered calls get the stored response (idempotentReplay): 480 re-sent, 0 not a replay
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
ok   recovery: every event ends with all requests succeeding within 60 s: restart postgres 18.6 s, restart whole stack 17.0 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
