# T17 chaos kill-replica: FAIL

Run mxt0m8rn. k6 `reserve-1000rps` at 1000 req/s for 100 s (summary: `20261218T1319-T17-kill-replica-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 95004 requests, failed 8.978%, reserve p99 1069 ms (whole run, outages included), dropped iterations 3047.
Witness: 12968 sends, 801 calls needed a retry, 0 of them had been applied before their answer was lost (the retry returned the stored response); 738 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"HTTP 503":1568}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| kill api-1 | 15.0 | 14.0 | 6 / 3008 | 2.6 | 0.3 | 2.9 | 259 |
| kill api-2 | 40.0 | 17.5 | 1373 / 4374 | 0.9 | 19.3 | 20.2 | 845 |
| kill api-3 | 65.0 | 15.0 | 80 / 3683 | 7.0 | 6.4 | 13.4 | 352 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 0 | 82 | 11 |
| 1 | 130 | 23 |
| 2 | 153 | 56 |
| 3 | 188 | 19 |
| 17 | 120 | 6 |
| 40 | 93 | 2 |
| 41 | 130 | 41 |
| 42 | 197 | 49 |
| 50 | 114 | 67 |
| 51 | 194 | 119 |
| 52 | 245 | 146 |
| 53 | 277 | 154 |
| 54 | 276 | 184 |
| 55 | 283 | 174 |
| 56 | 296 | 186 |
| 57 | 328 | 164 |
| 58 | 272 | 73 |
| 59 | 184 | 10 |
| 60 | 150 | 4 |
| 71 | 94 | 2 |
| 72 | 133 | 23 |
| 73 | 155 | 38 |
| 74 | 153 | 16 |
| 78 | 122 | 1 |

## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)

| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue | Postgres active backends by wait |
|---|---|---|---|
| 0 | 40 / 34 / 46 | 96 | LWLock:WALWrite 21, cpu 7, Client:ClientRead 2 |
| 1 | 43 / 43 / 37 | 99 | LWLock:WALWrite 24, cpu 11, IO:WalSync 1 |
| 2 | 102 / 88 / 102 | 100 | LWLock:WALWrite 10, Client:ClientRead 5, cpu 3 |
| 3 | 102 / 145 / 97 | 100 | LWLock:WALWrite 11, cpu 8, Lock:extend 4 |
| 4 | 2 / 1 / 5 | 84 | LWLock:WALWrite 5, cpu 2, IO:WalSync 1 |
| 17 | 0 / 20 / 16 | 101 | cpu 14, LWLock:WALWrite 9, LWLock:BufferContent 3 |
| 18 | 0 / 43 / 19 | 67 | cpu 6, LWLock:WALWrite 5, Client:ClientRead 1 |
| 41 | 198 / 0 / 186 | 99 | LWLock:WALWrite 9, cpu 1, IO:WalSync 1 |
| 42 | 190 / 0 / 204 | 102 | LWLock:WALWrite 10, cpu 7, IO:WalSync 1 |
| 43 | 13 / 0 / 11 | 81 | cpu 4, LWLock:WALWrite 2, IO:WalSync 1 |
| 50 | 233 / 0 / 255 | 101 | LWLock:WALWrite 27, cpu 4, Lock:transactionid 2 |
| 51 | 290 / 0 / 392 | 101 | LWLock:WALWrite 20, IO:WalSync 1, Lock:transactionid 1 |
| 52 | 407 / 0 / 336 | 99 | LWLock:WALWrite 31, LWLock:WALInsert 2, Client:ClientRead 1 |
| 53 | 320 / 0 / 364 | 101 | LWLock:WALWrite 3, cpu 2, IO:WalSync 1 |
| 54 | 434 / 0 / 295 | 101 | LWLock:WALWrite 12, Client:ClientRead 4, IO:WalSync 1 |
| 55 | 386 / 0 / 370 | 101 | LWLock:WALWrite 10, cpu 6, IO:WalSync 1 |
| 56 | 433 / 0 / 327 | 101 | LWLock:WALWrite 14, cpu 8, Client:ClientRead 3 |
| 57 | 399 / 0 / 336 | 101 | LWLock:WALWrite 24, cpu 5, IO:WalSync 1 |
| 58 | 185 / 0 / 168 | 101 | cpu 7, LWLock:WALWrite 3, IO:WalSync 1 |
| 59 | 74 / 0 / 60 | 101 | LWLock:WALWrite 11, cpu 9, Client:ClientRead 1 |
| 60 | 8 / 0 / 9 | 84 | cpu 17, IO:WalSync 1, LWLock:WALWrite 1 |
| 72 | 86 / 74 / 0 | 94 | LWLock:WALWrite 8, cpu 6, IO:WalSync 1 |
| 73 | 172 / 154 / 0 | 101 | cpu 4, IO:WalSync 1 |
| 74 | 79 / 46 / 0 | 96 | LWLock:WALWrite 7, cpu 3, IO:WalSync 1 |
| 78 | 26 / 15 / 0 | 100 | cpu 15, LWLock:WALWrite 5, IO:DataFileExtend 1 |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
ok   provider: re-sent answered calls get the stored response (idempotentReplay): 738 re-sent, 0 not a replay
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
ok   global: no wallet negative (balance, held, available, exposure), k6 players included: 0 of 27600 wallets
ok   global: every wallet equals opening + its ledger, k6 players included: 0 of 27600 wallets off the ledger
ok   global: no money movement applied twice (one ledger row per bet and kind, all bets): 0 duplicated (bet, kind) pairs
FAIL CA-2: k6 success rate above 99.5% through every replica kill: 91.022% of 95004 requests
FAIL CA-2: witness success rate above 99.5%: 87.909% of 12968 sends
FAIL recovery: every event ends with all requests succeeding within 10 s: kill api-1 2.9 s, kill api-2 20.2 s, kill api-3 13.4 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
