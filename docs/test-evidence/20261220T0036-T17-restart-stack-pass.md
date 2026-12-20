# T17 chaos restart-stack: PASS

Run mxv466w2. k6 `reserve-1000rps` at 880 req/s for 100 s (summary: `20261220T0034-T17-restart-stack-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 77571 requests, failed 21.500%, reserve p99 5218 ms (whole run, outages included), dropped iterations 6417.
Witness: 18746 sends, 1764 calls needed a retry, 87 of them had been applied before their answer was lost (the retry returned the stored response); 482 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"TypeError: fetch failed":4771,"HTTP 503":1822,"TimeoutError: The operation was aborted due to timeout":753}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| restart postgres | 20.0 | 19.1 | 2251 / 6452 | 0.3 | 19.2 | 19.5 | 4476 |
| restart whole stack | 55.0 | 17.3 | 5095 / 9896 | 0.3 | 16.6 | 16.9 | 3519 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 20 | 61 | 33 |
| 21 | 40 | 40 |
| 22 | 39 | 39 |
| 23 | 40 | 40 |
| 24 | 41 | 41 |
| 25 | 67 | 67 |
| 26 | 80 | 80 |
| 27 | 82 | 82 |
| 28 | 80 | 80 |
| 29 | 78 | 78 |
| 30 | 99 | 99 |
| 31 | 118 | 106 |
| 32 | 124 | 79 |
| 33 | 120 | 48 |
| 34 | 119 | 42 |
| 35 | 127 | 49 |
| 36 | 428 | 247 |
| 37 | 766 | 405 |
| 38 | 1039 | 496 |
| 39 | 882 | 100 |
| 55 | 108 | 76 |
| 56 | 166 | 166 |
| 57 | 221 | 221 |
| 58 | 255 | 255 |
| 59 | 286 | 286 |
| 60 | 323 | 323 |
| 61 | 379 | 379 |
| 62 | 408 | 408 |
| 63 | 453 | 453 |
| 64 | 474 | 474 |
| 65 | 532 | 532 |
| 66 | 558 | 558 |
| 67 | 618 | 618 |
| 68 | 485 | 69 |
| 69 | 127 | 12 |
| 70 | 392 | 14 |
| 71 | 815 | 251 |

## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)

| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue | Postgres active backends by wait |
|---|---|---|---|
| 36 | 411 / 273 / 135 | 301 | cpu 9, LWLock:WALWrite 6, IO:WalSync 1 |
| 37 | 94 / 307 / 503 | 301 | LWLock:WALWrite 24, cpu 7, Lock:transactionid 2 |
| 38 | 400 / 531 / 759 | 301 | cpu 9, LWLock:WALInsert 4, Client:ClientRead 2 |
| 39 | 66 / 118 / 11 | 294 | cpu 13, LWLock:WALInsert 11, LWLock:WALWrite 9 |
| 71 | 76 / 343 / 173 | 301 | cpu 7, LWLock:WALWrite 3, IO:WalSync 2 |
| 72 | 25 / 15 / 34 | 273 | cpu 9, LWLock:WALWrite 5, IO:WalSync 1 |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
ok   provider: re-sent answered calls get the stored response (idempotentReplay): 482 re-sent, 0 not a replay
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
ok   recovery: every event ends with all requests succeeding within 60 s: restart postgres 19.5 s, restart whole stack 16.9 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
