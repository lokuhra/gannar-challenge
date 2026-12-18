# T17 chaos kill-replica: FAIL

Run mxt0vdmz. k6 `reserve-1000rps` at 880 req/s for 100 s (summary: `20261218T1326-T17-kill-replica-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 86716 requests, failed 6.062%, reserve p99 757 ms (whole run, outages included), dropped iterations 367.
Witness: 12325 sends, 513 calls needed a retry, 5 of them had been applied before their answer was lost (the retry returned the stored response); 665 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"HTTP 503":925}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| kill api-1 | 15.0 | 14.9 | 70 / 3100 | 0.1 | 11.6 | 11.7 | 406 |
| kill api-2 | 40.0 | 14.7 | 739 / 3754 | 0.0 | 13.6 | 13.6 | 813 |
| kill api-3 | 65.0 | 14.5 | 9 / 3611 | 28.8 | 0.1 | 29.0 | 415 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 1 | 138 | 53 |
| 2 | 168 | 13 |
| 3 | 132 | 13 |
| 4 | 148 | 20 |
| 14 | 98 | 8 |
| 15 | 132 | 34 |
| 16 | 195 | 9 |
| 26 | 135 | 27 |
| 40 | 83 | 53 |
| 41 | 190 | 136 |
| 42 | 214 | 119 |
| 43 | 310 | 61 |
| 44 | 174 | 23 |
| 45 | 127 | 21 |
| 46 | 143 | 53 |
| 47 | 193 | 72 |
| 48 | 184 | 70 |
| 49 | 214 | 88 |
| 50 | 186 | 27 |
| 51 | 141 | 8 |
| 52 | 133 | 6 |
| 53 | 121 | 2 |
| 93 | 116 | 9 |

## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)

| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue | Postgres active backends by wait |
|---|---|---|---|
| 1 | 58 / 51 / 112 | 101 | Client:ClientRead 13, LWLock:WALWrite 8, cpu 6 |
| 2 | 110 / 105 / 93 | 99 | LWLock:WALWrite 34, cpu 6, LWLock:WALInsert 3 |
| 3 | 71 / 46 / 57 | 101 | LWLock:BufferContent 31, LWLock:WALWrite 6, cpu 5 |
| 4 | 57 / 53 / 62 | 101 | LWLock:WALWrite 24, cpu 12, Lock:transactionid 2 |
| 5 | 23 / 27 / 20 | 80 | LWLock:WALWrite 20, LWLock:BufferContent 12, cpu 5 |
| 14 | 13 / 6 / 10 | 101 | LWLock:WALWrite 34, cpu 6, LWLock:BufferContent 2 |
| 15 | 10 / 67 / 43 | 101 | LWLock:WALWrite 28, cpu 3, IO:WalSync 1 |
| 16 | 0 / 131 / 129 | 101 | cpu 6, LWLock:WALWrite 6, Client:ClientRead 2 |
| 26 | 0 / 107 / 109 | 94 | LWLock:WALWrite 25, cpu 7, LWLock:BufferContent 3 |
| 27 | 0 / 1 / 1 | 61 | LWLock:WALWrite 28, cpu 4, Client:ClientRead 1 |
| 40 | 124 / 0 / 110 | 101 | cpu 7, LWLock:BufferContent 7, IO:WalSync 1 |
| 41 | 299 / 0 / 417 | 101 | cpu 12, LWLock:WALWrite 4, Lock:transactionid 2 |
| 42 | 371 / 0 / 356 | 101 | LWLock:WALWrite 37, IO:WalSync 1 |
| 43 | 162 / 0 / 200 | 101 | LWLock:WALWrite 22, cpu 3, LWLock:BufferContent 3 |
| 44 | 92 / 0 / 87 | 100 | LWLock:WALWrite 13, cpu 8, IO:WalSync 1 |
| 45 | 115 / 0 / 34 | 101 | cpu 4, LWLock:BufferContent 2, Client:ClientRead 1 |
| 46 | 173 / 0 / 256 | 101 | LWLock:WALWrite 25, cpu 6, Lock:transactionid 2 |
| 47 | 227 / 0 / 226 | 101 | LWLock:LockManager 4, Client:ClientRead 1, cpu 1 |
| 48 | 188 / 0 / 219 | 101 | LWLock:WALWrite 5, cpu 3, Client:ClientRead 1 |
| 49 | 280 / 0 / 178 | 99 | LWLock:WALWrite 32, cpu 3, Lock:transactionid 1 |
| 50 | 112 / 0 / 106 | 101 | cpu 10, LWLock:WALWrite 10, IO:WalSync 1 |
| 51 | 25 / 0 / 51 | 96 | cpu 5, LWLock:WALWrite 3, Client:ClientRead 2 |
| 52 | 39 / 0 / 27 | 92 | cpu 13, LWLock:WALWrite 9, IO:WalSync 1 |
| 53 | 25 / 0 / 20 | 68 | cpu 5, LWLock:WALWrite 5, LWLock:ProcArray 1 |
| 92 | 3 / 8 / 3 | 77 | LWLock:WALWrite 28, cpu 9, Client:ClientRead 1 |
| 93 | 0 / 3 / 1 | 94 | LWLock:WALWrite 23, LWLock:BufferContent 9, cpu 8 |
| 94 | 16 / 27 / 20 | 82 | LWLock:WALWrite 26, cpu 10, IO:WalSync 1 |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
ok   provider: re-sent answered calls get the stored response (idempotentReplay): 665 re-sent, 0 not a replay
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
ok   global: no wallet negative (balance, held, available, exposure), k6 players included: 0 of 2950 wallets
ok   global: every wallet equals opening + its ledger, k6 players included: 0 of 2950 wallets off the ledger
ok   global: no money movement applied twice (one ledger row per bet and kind, all bets): 0 duplicated (bet, kind) pairs
FAIL CA-2: k6 success rate above 99.5% through every replica kill: 93.938% of 86716 requests
FAIL CA-2: witness success rate above 99.5%: 92.495% of 12325 sends
FAIL recovery: every event ends with all requests succeeding within 10 s: kill api-1 11.7 s, kill api-2 13.6 s, kill api-3 29.0 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
