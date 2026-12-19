# T17 chaos replica-down: FAIL

Run mxv1kz4z. k6 `reserve-1000rps` at 880 req/s for 100 s (summary: `20261219T2322-T17-replica-down-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 86360 requests, failed 3.155%, reserve p99 1614 ms (whole run, outages included), dropped iterations 1057.
Witness: 11995 sends, 329 calls needed a retry, 0 of them had been applied before their answer was lost (the retry returned the stored response); 241 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"HTTP 503":595}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| kill api-1 | 20.0 | 79.6 | 595 / 9599 | 51.8 | 23.8 | 75.6 | 1669 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 71 | 121 | 2 |
| 72 | 137 | 5 |
| 73 | 128 | 28 |
| 74 | 144 | 20 |
| 75 | 150 | 3 |
| 82 | 105 | 64 |
| 83 | 142 | 89 |
| 84 | 184 | 115 |
| 85 | 280 | 140 |
| 86 | 321 | 69 |
| 87 | 176 | 32 |
| 93 | 107 | 6 |
| 94 | 141 | 21 |
| 95 | 79 | 1 |

## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)

| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue | Postgres active backends by wait |
|---|---|---|---|
| 71 | 0 / 2 / 0 | 295 | LWLock:WALWrite 10, cpu 3, IO:WalSync 1 |
| 72 | 0 / 11 / 13 | 293 | LWLock:WALWrite 7, cpu 3 |
| 73 | 0 / 32 / 24 | 301 | cpu 7, LWLock:WALWrite 2, IO:WalSync 1 |
| 74 | 0 / 111 / 156 | 301 | cpu 7 |
| 75 | 0 / 28 / 18 | 300 | cpu 9, LWLock:BufferContent 3, Client:ClientRead 2 |
| 82 | 0 / 124 / 203 | 301 | cpu 3, LWLock:WALWrite 3, IO:WalSync 1 |
| 83 | 0 / 282 / 290 | 301 | cpu 7, IO:WalSync 1, LWLock:BufferContent 1 |
| 84 | 0 / 303 / 387 | 301 | LWLock:WALWrite 11, cpu 4, Client:ClientRead 1 |
| 85 | 0 / 301 / 301 | 301 | cpu 4, Client:ClientRead 3, LWLock:WALWrite 3 |
| 86 | 0 / 148 / 180 | 301 | LWLock:WALWrite 16, cpu 5, IO:WalSync 1 |
| 87 | 0 / 64 / 58 | 301 | cpu 12, LWLock:WALWrite 4 |
| 88 | 0 / 27 / 45 | 281 | LWLock:WALWrite 31, cpu 5, IO:WalSync 1 |
| 94 | 0 / 80 / 92 | 298 | cpu 13, LWLock:WALWrite 6, IO:WalSync 1 |
| 95 | 0 / 17 / 13 | 295 | cpu 10, LWLock:WALWrite 4, IO:WalSync 1 |
| 96 | 0 / 5 / 5 | 271 | cpu 12, LWLock:WALWrite 11, Client:ClientRead 1 |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
ok   provider: re-sent answered calls get the stored response (idempotentReplay): 241 re-sent, 0 not a replay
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
ok   global: no wallet negative (balance, held, available, exposure), k6 players included: 0 of 5905 wallets
ok   global: every wallet equals opening + its ledger, k6 players included: 0 of 5905 wallets off the ledger
ok   global: no money movement applied twice (one ledger row per bet and kind, all bets): 0 duplicated (bet, kind) pairs
FAIL CA-2: k6 success rate at least 100.0% through every replica kill: 96.845% of 86360 requests
FAIL CA-6: reserve p99 under 300 ms over the whole run: 1614 ms
FAIL CA-2: witness success rate above 99.5%: 95.040% of 11995 sends
FAIL recovery: every event ends with all requests succeeding within 10 s: kill api-1 75.6 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
