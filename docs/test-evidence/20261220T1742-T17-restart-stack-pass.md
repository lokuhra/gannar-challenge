# T17 chaos restart-stack: PASS

Run mxw4szzn. k6 `reserve-1000rps` at 880 req/s for 100 s (summary: `20261220T1740-T17-restart-stack-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 77547 requests, failed 21.436%, reserve p99 5030 ms (whole run, outages included), dropped iterations 6389.
Witness: 18651 sends, 1577 calls needed a retry, 63 of them had been applied before their answer was lost (the retry returned the stored response); 481 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"TypeError: fetch failed":4791,"HTTP 503":1780,"TimeoutError: The operation was aborted due to timeout":680}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| restart postgres | 20.0 | 18.2 | 2096 / 6296 | 0.3 | 18.3 | 18.6 | 4195 |
| restart whole stack | 55.0 | 17.2 | 5155 / 9957 | 0.3 | 16.3 | 16.6 | 3081 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 20 | 65 | 33 |
| 21 | 40 | 40 |
| 22 | 39 | 39 |
| 23 | 40 | 40 |
| 24 | 41 | 41 |
| 25 | 67 | 67 |
| 26 | 79 | 79 |
| 27 | 79 | 79 |
| 28 | 80 | 80 |
| 29 | 81 | 81 |
| 30 | 99 | 98 |
| 31 | 115 | 108 |
| 32 | 121 | 79 |
| 33 | 122 | 67 |
| 34 | 121 | 75 |
| 35 | 129 | 82 |
| 36 | 569 | 466 |
| 37 | 1239 | 501 |
| 38 | 981 | 41 |
| 55 | 107 | 72 |
| 56 | 167 | 167 |
| 57 | 215 | 215 |
| 58 | 238 | 238 |
| 59 | 290 | 290 |
| 60 | 338 | 338 |
| 61 | 357 | 357 |
| 62 | 421 | 421 |
| 63 | 453 | 453 |
| 64 | 489 | 489 |
| 65 | 526 | 526 |
| 66 | 575 | 575 |
| 67 | 615 | 615 |
| 68 | 498 | 81 |
| 69 | 127 | 26 |
| 70 | 439 | 136 |
| 71 | 1091 | 156 |

## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)

| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue | Postgres active backends by wait |
|---|---|---|---|
| 36 | 387 / 802 / 732 | 302 | LWLock:WALWrite 37, Lock:extend 7, cpu 2 |
| 37 | 510 / 428 / 479 | 301 | cpu 5, LWLock:WALWrite 2, IO:WalSync 1 |
| 38 | 54 / 50 / 45 | 294 | LWLock:WALWrite 36, cpu 6, Client:ClientRead 1 |
| 70 | 0 / 1 / 0 | 301 | cpu 13, LWLock:WALWrite 7, IO:WalSync 1 |
| 71 | 211 / 278 / 168 | 301 | LWLock:WALInsert 23, cpu 14, LWLock:WALWrite 6 |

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
ok   recovery: every event ends with all requests succeeding within 60 s: restart postgres 18.6 s, restart whole stack 16.6 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
