# T17 chaos kill-replica: FAIL

Run mxtstwx8. k6 `reserve-1000rps` at 880 req/s for 100 s (summary: `20261219T0229-T17-kill-replica-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 85369 requests, failed 8.904%, reserve p99 1501 ms (whole run, outages included), dropped iterations 1220.
Witness: 12705 sends, 857 calls needed a retry, 12 of them had been applied before their answer was lost (the retry returned the stored response); 721 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"HTTP 503":1305}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| kill api-1 | 15.0 | 15.4 | 669 / 3781 | 0.1 | 22.4 | 22.5 | 1402 |
| kill api-2 | 40.0 | 15.2 | 166 / 3192 | 3.3 | 12.4 | 15.7 | 1157 |
| kill api-3 | 65.0 | 15.6 | 399 / 4032 | 3.1 | 11.6 | 14.7 | 1185 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 12 | 104 | 3 |
| 13 | 118 | 29 |
| 14 | 155 | 39 |
| 15 | 180 | 64 |
| 16 | 242 | 107 |
| 17 | 191 | 48 |
| 18 | 201 | 40 |
| 20 | 103 | 5 |
| 21 | 136 | 13 |
| 22 | 117 | 21 |
| 23 | 114 | 39 |
| 24 | 198 | 44 |
| 25 | 155 | 14 |
| 26 | 144 | 57 |
| 27 | 162 | 37 |
| 28 | 155 | 34 |
| 29 | 158 | 27 |
| 31 | 111 | 10 |
| 32 | 118 | 25 |
| 33 | 142 | 14 |
| 34 | 148 | 37 |
| 35 | 137 | 11 |
| 36 | 127 | 17 |
| 37 | 168 | 5 |
| 43 | 115 | 24 |
| 44 | 147 | 20 |
| 45 | 150 | 1 |
| 54 | 128 | 74 |
| 55 | 180 | 47 |
| 68 | 123 | 22 |
| 72 | 85 | 1 |
| 73 | 129 | 71 |
| 74 | 165 | 41 |
| 75 | 190 | 70 |
| 76 | 168 | 59 |
| 77 | 203 | 81 |
| 78 | 169 | 45 |
| 79 | 180 | 9 |

## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)

| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue | Postgres active backends by wait |
|---|---|---|---|
| 13 | 89 / 78 / 82 | 301 | LWLock:LockManager 18, cpu 13, LWLock:WALWrite 5 |
| 14 | 102 / 82 / 96 | 301 | LWLock:XidGen 17, cpu 6, LWLock:WALInsert 6 |
| 15 | 15 / 68 / 55 | 295 | LWLock:WALWrite 25, cpu 5, Client:ClientRead 2 |
| 16 | 0 / 330 / 423 | 301 | cpu 4, LWLock:WALWrite 2, IO:WalSync 1 |
| 17 | 0 / 119 / 158 | 301 | cpu 13, LWLock:WALWrite 5, LWLock:WALInsert 3 |
| 18 | 0 / 147 / 114 | 301 | cpu 3 |
| 19 | 0 / 19 / 16 | 279 | cpu 8, LWLock:WALWrite 2, IO:WalSync 1 |
| 21 | 0 / 60 / 49 | 298 | LWLock:WALWrite 18, cpu 9, Client:ClientRead 2 |
| 22 | 0 / 96 / 74 | 301 | cpu 13, LWLock:WALWrite 5, IO:WalSync 1 |
| 23 | 0 / 137 / 205 | 300 | LWLock:WALWrite 36, IO:WalSync 1 |
| 24 | 0 / 147 / 170 | 300 | LWLock:WALWrite 15, cpu 7, Client:ClientRead 1 |
| 25 | 0 / 64 / 69 | 301 | cpu 10, LWLock:WALWrite 6, IO:WalSync 1 |
| 26 | 0 / 151 / 130 | 301 | LWLock:WALWrite 10, LWLock:BufferContent 6, cpu 4 |
| 27 | 0 / 135 / 151 | 300 | cpu 3, LWLock:WALWrite 2, IO:WalSync 1 |
| 28 | 0 / 149 / 165 | 301 | cpu 8, LWLock:WALWrite 7, Client:ClientRead 3 |
| 29 | 0 / 128 / 111 | 300 | LWLock:WALWrite 25, cpu 2, IO:WalSync 1 |
| 30 | 0 / 21 / 20 | 231 | LWLock:WALWrite 9, cpu 4, Client:ClientRead 1 |
| 31 | 14 / 30 / 31 | 293 | cpu 18, LWLock:WALWrite 6, LWLock:WALInsert 3 |
| 32 | 15 / 31 / 65 | 301 | LWLock:WALWrite 39, cpu 9, IO:WalSync 1 |
| 33 | 64 / 39 / 60 | 301 | LWLock:WALWrite 23, cpu 11, LWLock:LockManager 2 |
| 34 | 102 / 86 / 88 | 301 | LWLock:WALWrite 15, cpu 11, Client:ClientRead 2 |
| 35 | 99 / 13 / 16 | 300 | cpu 14, LWLock:BufferContent 7, LWLock:WALWrite 7 |
| 36 | 38 / 74 / 55 | 299 | cpu 16, LWLock:WALInsert 2, LWLock:WALWrite 2 |
| 37 | 0 / 50 / 49 | 300 | cpu 12, IPC:XactGroupUpdate 12, LWLock:WALWrite 6 |
| 43 | 83 / 0 / 87 | 298 | LWLock:WALWrite 14, cpu 7, IO:WalSync 1 |
| 44 | 83 / 0 / 95 | 299 | cpu 7, LWLock:WALWrite 4, IO:WalSync 1 |
| 45 | 14 / 0 / 1 | 290 | cpu 13, LWLock:WALWrite 10, IO:WalSync 1 |
| 54 | 264 / 0 / 198 | 300 | LWLock:WALWrite 25, cpu 5, LWLock:BufferContent 3 |
| 55 | 137 / 0 / 64 | 291 | cpu 5, LWLock:WALWrite 2, Client:ClientRead 1 |
| 56 | 31 / 0 / 17 | 293 | LWLock:LockManager 15, LWLock:WALWrite 11, cpu 9 |
| 68 | 129 / 57 / 0 | 301 | cpu 12, LWLock:WALWrite 8, LWLock:WALInsert 2 |
| 73 | 212 / 179 / 0 | 301 | cpu 3, LWLock:BufferContent 3, IO:WalSync 1 |
| 74 | 142 / 157 / 0 | 301 | cpu 12, LWLock:WALWrite 4, LWLock:BufferContent 3 |
| 75 | 199 / 179 / 0 | 300 | Timeout:SpinDelay 16, LWLock:WALWrite 6, cpu 5 |
| 76 | 168 / 174 / 0 | 299 | LWLock:WALWrite 20, cpu 2, Client:ClientRead 1 |
| 77 | 200 / 201 / 0 | 301 | LWLock:WALWrite 22, LWLock:BufferContent 4, Client:ClientRead 2 |
| 78 | 202 / 215 / 0 | 301 | cpu 8, LWLock:WALWrite 4, LWLock:BufferContent 3 |
| 79 | 76 / 73 / 0 | 298 | LWLock:WALWrite 13, cpu 4, LWLock:BufferContent 2 |
| 80 | 12 / 6 / 0 | 284 | LWLock:WALWrite 9, cpu 7, Client:ClientRead 1 |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
ok   provider: re-sent answered calls get the stored response (idempotentReplay): 721 re-sent, 0 not a replay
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
ok   global: no wallet negative (balance, held, available, exposure), k6 players included: 0 of 2955 wallets
ok   global: every wallet equals opening + its ledger, k6 players included: 0 of 2955 wallets off the ledger
ok   global: no money movement applied twice (one ledger row per bet and kind, all bets): 0 duplicated (bet, kind) pairs
FAIL CA-2: k6 success rate at least 100.0% through every replica kill: 91.096% of 85369 requests
FAIL CA-6: reserve p99 under 300 ms over the whole run: 1501 ms
FAIL CA-2: witness success rate above 99.5%: 89.728% of 12705 sends
FAIL recovery: every event ends with all requests succeeding within 10 s: kill api-1 22.5 s, kill api-2 15.7 s, kill api-3 14.7 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
