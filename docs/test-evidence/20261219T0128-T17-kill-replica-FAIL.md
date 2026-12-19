# T17 chaos kill-replica: FAIL

Run mxtqle2v. k6 `reserve-1000rps` at 880 req/s for 100 s (summary: `20261219T0126-T17-kill-replica-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 86359 requests, failed 1.568%, reserve p99 1135 ms (whole run, outages included), dropped iterations 1230.
Witness: 11587 sends, 139 calls needed a retry, 0 of them had been applied before their answer was lost (the retry returned the stored response); 689 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"HTTP 503":187}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| kill api-1 | 15.0 | 15.5 | 108 / 3153 | 2.1 | 11.7 | 13.9 | 1130 |
| kill api-2 | 40.0 | 14.9 | 0 / 2989 | - | 0.0 | 0.0 | 289 |
| kill api-3 | 65.0 | 15.3 | 79 / 3692 | 2.8 | 12.3 | 15.1 | 1147 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 17 | 142 | 40 |
| 18 | 159 | 14 |
| 19 | 137 | 12 |
| 20 | 141 | 2 |
| 27 | 78 | 1 |
| 28 | 134 | 39 |
| 67 | 77 | 11 |
| 68 | 134 | 33 |
| 69 | 159 | 20 |
| 70 | 142 | 2 |
| 72 | 123 | 1 |
| 79 | 98 | 6 |
| 80 | 113 | 6 |

## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)

| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue | Postgres active backends by wait |
|---|---|---|---|
| 17 | 0 / 85 / 106 | 301 | cpu 6, LWLock:WALWrite 6, Client:ClientRead 3 |
| 18 | 0 / 71 / 79 | 299 | LWLock:WALWrite 15, cpu 6, Client:ClientRead 2 |
| 19 | 0 / 46 / 56 | 295 | LWLock:WALWrite 36, cpu 1, IO:WalSync 1 |
| 20 | 0 / 24 / 29 | 301 | LWLock:WALWrite 19, cpu 6, IO:WalSync 1 |
| 28 | 0 / 141 / 142 | 300 | cpu 14, LWLock:WALWrite 13, Client:ClientRead 1 |
| 29 | 0 / 22 / 17 | 284 | LWLock:LockManager 12, cpu 6, IO:WalSync 1 |
| 68 | 189 / 142 / 0 | 301 | LWLock:BufferContent 15, cpu 12, IO:DataFileExtend 1 |
| 69 | 73 / 63 / 0 | 300 | LWLock:WALWrite 26, cpu 5, LWLock:BufferContent 3 |
| 70 | 20 / 81 / 0 | 294 | LWLock:WALWrite 19, cpu 8 |
| 72 | 12 / 8 / 0 | 298 | cpu 10, LWLock:WALWrite 4, IO:WalSync 1 |
| 80 | 50 / 85 / 0 | 295 | cpu 18, LWLock:BufferContent 17, Lock:extend 3 |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
ok   provider: re-sent answered calls get the stored response (idempotentReplay): 689 re-sent, 0 not a replay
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
ok   global: no wallet negative (balance, held, available, exposure), k6 players included: 0 of 2950 wallets
ok   global: every wallet equals opening + its ledger, k6 players included: 0 of 2950 wallets off the ledger
ok   global: no money movement applied twice (one ledger row per bet and kind, all bets): 0 duplicated (bet, kind) pairs
FAIL CA-2: k6 success rate at least 100.0% through every replica kill: 98.432% of 86359 requests
FAIL CA-6: reserve p99 under 300 ms over the whole run: 1135 ms
FAIL CA-2: witness success rate above 99.5%: 98.386% of 11587 sends
FAIL recovery: every event ends with all requests succeeding within 10 s: kill api-1 13.9 s, kill api-2 0.0 s, kill api-3 15.1 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
