# T17 chaos kill-replica: FAIL

Run mxtsr4al. k6 `reserve-1000rps` at 880 req/s for 100 s (summary: `20261219T0227-T17-kill-replica-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 85456 requests, failed 14.462%, reserve p99 1015 ms (whole run, outages included), dropped iterations 429.
Witness: 15030 sends, 1601 calls needed a retry, 8 of them had been applied before their answer was lost (the retry returned the stored response); 749 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"HTTP 503":3630}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| kill api-1 | 15.0 | 15.3 | 1535 / 4362 | 8.5 | 16.5 | 25.0 | 1256 |
| kill api-2 | 40.0 | 15.1 | 1827 / 4971 | 0.0 | 11.0 | 11.0 | 829 |
| kill api-3 | 65.0 | 15.4 | 269 / 3901 | 9.1 | 10.0 | 19.1 | 600 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 23 | 87 | 26 |
| 24 | 171 | 63 |
| 25 | 191 | 86 |
| 26 | 213 | 69 |
| 27 | 171 | 44 |
| 28 | 168 | 46 |
| 29 | 153 | 45 |
| 30 | 159 | 46 |
| 31 | 156 | 23 |
| 32 | 136 | 51 |
| 33 | 165 | 81 |
| 34 | 224 | 126 |
| 35 | 210 | 129 |
| 36 | 262 | 164 |
| 37 | 280 | 207 |
| 38 | 335 | 187 |
| 39 | 324 | 141 |
| 40 | 245 | 167 |
| 41 | 302 | 169 |
| 42 | 303 | 200 |
| 43 | 321 | 204 |
| 44 | 314 | 200 |
| 45 | 334 | 180 |
| 46 | 278 | 161 |
| 47 | 292 | 183 |
| 48 | 302 | 157 |
| 49 | 308 | 164 |
| 50 | 266 | 42 |
| 74 | 130 | 13 |
| 78 | 97 | 30 |
| 79 | 181 | 101 |
| 80 | 218 | 54 |
| 81 | 167 | 48 |
| 82 | 154 | 16 |
| 83 | 130 | 5 |
| 84 | 132 | 2 |

## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)

| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue | Postgres active backends by wait |
|---|---|---|---|
| 23 | 0 / 44 / 55 | 101 | cpu 8, LWLock:WALInsert 5, LWLock:BufferContent 4 |
| 24 | 0 / 198 / 180 | 101 | LWLock:WALWrite 36, IO:WalSync 1, Lock:transactionid 1 |
| 25 | 0 / 229 / 218 | 101 | Client:ClientRead 4, cpu 3, LWLock:WALWrite 3 |
| 26 | 0 / 220 / 208 | 100 | LWLock:WALWrite 10, cpu 6, LWLock:BufferContent 2 |
| 27 | 0 / 156 / 139 | 101 | cpu 7, LWLock:WALWrite 3, Client:ClientRead 2 |
| 28 | 0 / 134 / 115 | 101 | cpu 9, LWLock:WALWrite 3, IO:DataFileExtend 1 |
| 29 | 0 / 150 / 192 | 101 | cpu 11, LWLock:WALWrite 6, Client:ClientRead 4 |
| 30 | 0 / 190 / 213 | 94 | cpu 13, LWLock:WALWrite 5, LWLock:WALInsert 2 |
| 31 | 24 / 52 / 54 | 101 | LWLock:WALWrite 30, cpu 10, Lock:transactionid 3 |
| 32 | 55 / 173 / 150 | 100 | cpu 14, Timeout:SpinDelay 13, LWLock:WALWrite 4 |
| 33 | 159 / 156 / 197 | 101 | LWLock:WALWrite 10, cpu 5, Client:ClientRead 2 |
| 34 | 149 / 191 / 174 | 101 | LWLock:WALWrite 19, cpu 8, Client:ClientRead 1 |
| 35 | 326 / 132 / 166 | 101 | LWLock:WALWrite 54, IO:WalSync 1, Lock:transactionid 1 |
| 36 | 248 / 208 / 197 | 101 | cpu 16, Lock:transactionid 2, Client:ClientRead 1 |
| 37 | 256 / 283 / 238 | 101 | LWLock:WALWrite 22, cpu 8, LWLock:BufferContent 5 |
| 38 | 235 / 226 / 220 | 101 | cpu 6, LWLock:WALWrite 5, IO:WalSync 1 |
| 39 | 145 / 161 / 196 | 101 | LWLock:WALWrite 8, cpu 7, IO:WalSync 1 |
| 40 | 288 / 67 / 231 | 99 | cpu 9, Client:ClientRead 4, LWLock:LockManager 3 |
| 41 | 349 / 0 / 406 | 101 |  |
| 42 | 284 / 0 / 415 | 101 | Client:ClientRead 2, cpu 2, IO:WalSync 1 |
| 43 | 370 / 0 / 363 | 101 | LWLock:WALWrite 29, cpu 3, IO:WalSync 1 |
| 44 | 265 / 0 / 374 | 99 | cpu 7, LWLock:WALWrite 2, IO:WalSync 1 |
| 45 | 333 / 0 / 314 | 101 | cpu 3, LWLock:WALWrite 2, Client:ClientRead 1 |
| 46 | 335 / 0 / 283 | 101 | LWLock:WALWrite 6, cpu 4, Client:ClientRead 2 |
| 47 | 256 / 0 / 408 | 101 | LWLock:WALWrite 10, cpu 6, IO:WalSync 1 |
| 48 | 324 / 0 / 294 | 101 | cpu 13, LWLock:WALWrite 7, LWLock:BufferContent 2 |
| 49 | 259 / 0 / 352 | 101 | cpu 9, LWLock:WALWrite 9, Client:ClientRead 1 |
| 50 | 123 / 0 / 80 | 100 | LWLock:WALWrite 33, cpu 4, IO:WalSync 1 |
| 51 | 10 / 0 / 9 | 58 | LWLock:WALWrite 13, cpu 7, IO:WalSync 1 |
| 54 | 11 / 0 / 12 | 92 | cpu 4, Client:ClientRead 2, IO:DataFileExtend 1 |
| 65 | 0 / 2 / 0 | 65 | LWLock:WALWrite 15, cpu 7, IO:DataFileExtend 1 |
| 74 | 57 / 62 / 0 | 93 | cpu 15, LWLock:WALWrite 9, IO:WalSync 1 |
| 78 | 80 / 75 / 0 | 101 | LWLock:WALWrite 20, cpu 7, IO:WalSync 1 |
| 79 | 276 / 270 / 0 | 102 | LWLock:WALWrite 12, cpu 10, IO:WalSync 1 |
| 80 | 215 / 222 / 0 | 100 | cpu 17, LWLock:WALWrite 17, Timeout:SpinDelay 13 |
| 81 | 62 / 88 / 57 | 101 | cpu 18, LWLock:WALWrite 9, LWLock:BufferContent 6 |
| 82 | 45 / 29 / 45 | 99 | cpu 16, LWLock:WALWrite 9, Lock:transactionid 2 |
| 83 | 20 / 67 / 15 | 93 | LWLock:BufferContent 29, LWLock:WALWrite 10, cpu 8 |
| 84 | 14 / 13 / 32 | 95 | LWLock:BufferContent 25, LWLock:WALWrite 12, cpu 7 |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
ok   provider: re-sent answered calls get the stored response (idempotentReplay): 749 re-sent, 0 not a replay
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
FAIL CA-2: k6 success rate at least 100.0% through every replica kill: 85.538% of 85456 requests
FAIL CA-6: reserve p99 under 300 ms over the whole run: 1015 ms
FAIL CA-2: witness success rate above 99.5%: 75.848% of 15030 sends
FAIL recovery: every event ends with all requests succeeding within 10 s: kill api-1 25.0 s, kill api-2 11.0 s, kill api-3 19.1 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
