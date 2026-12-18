# T17 chaos kill-replica: FAIL

Run mxt0orc0. k6 `reserve-1000rps` at 1000 req/s for 100 s (summary: `20261218T1321-T17-kill-replica-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 98530 requests, failed 3.207%, reserve p99 886 ms (whole run, outages included), dropped iterations 826.
Witness: 12248 sends, 426 calls needed a retry, 15 of them had been applied before their answer was lost (the retry returned the stored response); 637 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"HTTP 503":809,"TypeError: fetch failed":39}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| kill api-1 | 15.0 | 16.6 | 619 / 3914 | 0.1 | 15.0 | 15.1 | 1001 |
| kill api-2 | 40.0 | 14.0 | 0 / 3002 | - | 0.0 | 0.0 | 115 |
| kill api-3 | 65.0 | 14.0 | 3 / 3605 | 1.5 | 0.0 | 1.6 | 221 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 11 | 95 | 12 |
| 12 | 144 | 57 |
| 13 | 53 | 19 |
| 14 | 124 | 108 |
| 15 | 462 | 248 |
| 16 | 236 | 175 |
| 17 | 472 | 169 |
| 18 | 185 | 19 |
| 19 | 142 | 23 |
| 20 | 155 | 6 |
| 29 | 122 | 6 |
| 30 | 139 | 3 |
| 66 | 137 | 3 |

## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)

| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue | Postgres active backends by wait |
|---|---|---|---|
| 11 | 15 / 15 / 19 | 100 |  |
| 12 | 162 / 183 / 192 | 101 | LWLock:WALWrite 11, cpu 7, Client:ClientRead 1 |
| 13 | 11 / 12 / 11 | 0 |  |
| 14 | 47 / 51 / 32 | 101 |  |
| 15 | 284 / 130 / 264 | 101 | Client:ClientRead 4, LWLock:WALWrite 1 |
| 16 | 127 / 221 / 213 | 101 | LWLock:WALWrite 11, cpu 4, Client:ClientRead 1 |
| 17 | 0 / 621 / 403 | 101 | cpu 8, LWLock:WALWrite 4, Client:ClientRead 1 |
| 18 | 0 / 140 / 69 | 98 | LWLock:WALWrite 21, cpu 5, IO:WalSync 1 |
| 19 | 0 / 70 / 65 | 101 | Client:ClientRead 10, cpu 6, LWLock:WALWrite 2 |
| 20 | 0 / 49 / 71 | 100 | cpu 7, LWLock:WALWrite 4, IO:WalSync 1 |
| 29 | 0 / 21 / 32 | 101 | LWLock:WALWrite 28, cpu 4, Client:ClientRead 1 |
| 30 | 0 / 9 / 12 | 101 | cpu 6, LWLock:WALWrite 3, IO:WalSync 1 |
| 66 | 19 / 11 / 0 | 82 | cpu 13, LWLock:WALWrite 7, Client:ClientRead 1 |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
ok   provider: re-sent answered calls get the stored response (idempotentReplay): 637 re-sent, 0 not a replay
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
ok   global: no wallet negative (balance, held, available, exposure), k6 players included: 0 of 30550 wallets
ok   global: every wallet equals opening + its ledger, k6 players included: 0 of 30550 wallets off the ledger
ok   global: no money movement applied twice (one ledger row per bet and kind, all bets): 0 duplicated (bet, kind) pairs
FAIL CA-2: k6 success rate above 99.5% through every replica kill: 96.793% of 98530 requests
FAIL CA-2: witness success rate above 99.5%: 93.076% of 12248 sends
FAIL recovery: every event ends with all requests succeeding within 10 s: kill api-1 15.1 s, kill api-2 0.0 s, kill api-3 1.6 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
