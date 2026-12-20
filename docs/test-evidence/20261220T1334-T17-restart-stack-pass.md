# T17 chaos restart-stack: PASS

Run mxvvxs1k. k6 `reserve-1000rps` at 880 req/s for 100 s (summary: `20261220T1332-T17-restart-stack-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 77246 requests, failed 23.231%, reserve p99 5034 ms (whole run, outages included), dropped iterations 6408.
Witness: 20267 sends, 1962 calls needed a retry, 76 of them had been applied before their answer was lost (the retry returned the stored response); 483 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"TypeError: fetch failed":4894,"HTTP 503":3279,"TimeoutError: The operation was aborted due to timeout":694}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| restart postgres | 20.0 | 18.1 | 3263 / 7463 | 0.3 | 19.4 | 19.7 | 3660 |
| restart whole stack | 55.0 | 17.5 | 5604 / 10407 | 0.3 | 17.0 | 17.4 | 3338 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 20 | 66 | 28 |
| 21 | 40 | 40 |
| 22 | 40 | 40 |
| 23 | 39 | 39 |
| 24 | 40 | 40 |
| 25 | 64 | 64 |
| 26 | 80 | 80 |
| 27 | 79 | 79 |
| 28 | 80 | 80 |
| 29 | 81 | 81 |
| 30 | 96 | 96 |
| 31 | 117 | 117 |
| 32 | 124 | 110 |
| 33 | 116 | 78 |
| 34 | 121 | 83 |
| 35 | 127 | 99 |
| 36 | 960 | 944 |
| 37 | 851 | 365 |
| 38 | 1048 | 499 |
| 39 | 1093 | 301 |
| 55 | 107 | 67 |
| 56 | 158 | 158 |
| 57 | 210 | 210 |
| 58 | 246 | 246 |
| 59 | 296 | 296 |
| 60 | 335 | 335 |
| 61 | 357 | 357 |
| 62 | 420 | 420 |
| 63 | 441 | 441 |
| 64 | 489 | 489 |
| 65 | 532 | 532 |
| 66 | 566 | 566 |
| 67 | 623 | 623 |
| 68 | 570 | 192 |
| 69 | 172 | 21 |
| 70 | 218 | 29 |
| 71 | 1144 | 571 |
| 72 | 711 | 51 |

## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)

| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue | Postgres active backends by wait |
|---|---|---|---|
| 36 | 1103 / 1111 / 983 | 302 | LWLock:WALWrite 59, IO:WalSync 1 |
| 37 | 352 / 337 / 245 | 301 | LWLock:WALWrite 4, cpu 2, Client:ClientRead 1 |
| 38 | 253 / 306 / 401 | 301 | LWLock:WALWrite 13, cpu 4, Client:ClientRead 1 |
| 39 | 191 / 258 / 245 | 300 | IPC:ProcarrayGroupUpdate 32, Client:ClientRead 5, cpu 4 |
| 70 | 45 / 0 / 0 | 301 | LWLock:BufferContent 18, cpu 15, LWLock:WALInsert 8 |
| 71 | 488 / 255 / 320 | 301 | LWLock:WALWrite 16, cpu 8, LWLock:WALInsert 6 |
| 72 | 46 / 40 / 34 | 291 | LWLock:WALWrite 41, cpu 5, Client:ClientRead 1 |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
ok   provider: re-sent answered calls get the stored response (idempotentReplay): 483 re-sent, 0 not a replay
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
ok   recovery: every event ends with all requests succeeding within 60 s: restart postgres 19.7 s, restart whole stack 17.4 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
