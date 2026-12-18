# T17 chaos kill-replica: FAIL

Run mxt16mld. k6 `reserve-1000rps` at 880 req/s for 100 s (summary: `20261218T1335-T17-kill-replica-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 87189 requests, failed 2.911%, reserve p99 572 ms (whole run, outages included), dropped iterations 356.
Witness: 11878 sends, 296 calls needed a retry, 0 of them had been applied before their answer was lost (the retry returned the stored response); 719 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"HTTP 503":478}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| kill api-1 | 15.0 | 14.5 | 164 / 3166 | 3.2 | 7.8 | 11.0 | 563 |
| kill api-2 | 40.0 | 13.9 | 0 / 3000 | - | 0.0 | 0.0 | 158 |
| kill api-3 | 65.0 | 15.0 | 314 / 3916 | 8.2 | 21.1 | 29.3 | 727 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 18 | 98 | 39 |
| 19 | 220 | 41 |
| 21 | 147 | 10 |
| 24 | 101 | 25 |
| 25 | 181 | 46 |
| 26 | 167 | 3 |
| 73 | 123 | 46 |
| 74 | 195 | 12 |
| 77 | 96 | 6 |
| 78 | 127 | 80 |
| 79 | 219 | 110 |
| 80 | 221 | 52 |
| 81 | 149 | 5 |
| 82 | 168 | 1 |
| 94 | 142 | 2 |

## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)

| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue | Postgres active backends by wait |
|---|---|---|---|
| 18 | 0 / 54 / 106 | 101 | cpu 5, LWLock:BufferContent 4, LWLock:WALInsert 2 |
| 19 | 0 / 150 / 208 | 101 | LWLock:WALWrite 14, cpu 4, LWLock:WALInsert 2 |
| 20 | 0 / 4 / 3 | 48 | cpu 3, LWLock:WALWrite 3, IO:WalSync 1 |
| 21 | 0 / 30 / 31 | 101 | LWLock:WALWrite 5, cpu 4, IO:WalSync 1 |
| 24 | 0 / 55 / 30 | 92 | LWLock:WALWrite 14, cpu 9, IO:WalSync 1 |
| 25 | 0 / 210 / 178 | 101 | cpu 3, LWLock:WALWrite 3, LWLock:BufferContent 2 |
| 26 | 0 / 22 / 25 | 73 | Client:ClientRead 4, cpu 2, IO:WalSync 1 |
| 73 | 112 / 81 / 0 | 93 | cpu 13, LWLock:WALWrite 3, IO:WalSync 1 |
| 74 | 104 / 101 / 0 | 97 | cpu 3, LWLock:WALWrite 2, IO:WalSync 1 |
| 78 | 204 / 169 / 0 | 101 | LWLock:WALWrite 16, cpu 4, IO:WalSync 1 |
| 79 | 306 / 288 / 0 | 101 | cpu 3, LWLock:WALWrite 1 |
| 80 | 183 / 203 / 0 | 96 | LWLock:WALWrite 46, Client:ClientRead 2, IO:WalSync 1 |
| 81 | 50 / 43 / 0 | 99 | LWLock:WALWrite 50, cpu 3, IO:WalSync 1 |
| 82 | 15 / 8 / 6 | 100 | cpu 5, IO:WalSync 1 |
| 94 | 24 / 6 / 7 | 91 | LWLock:WALWrite 9, cpu 2, IO:WalSync 1 |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
ok   provider: re-sent answered calls get the stored response (idempotentReplay): 719 re-sent, 0 not a replay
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
FAIL CA-2: k6 success rate above 99.5% through every replica kill: 97.089% of 87189 requests
FAIL CA-2: witness success rate above 99.5%: 95.976% of 11878 sends
FAIL recovery: every event ends with all requests succeeding within 10 s: kill api-1 11.0 s, kill api-2 0.0 s, kill api-3 29.3 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
