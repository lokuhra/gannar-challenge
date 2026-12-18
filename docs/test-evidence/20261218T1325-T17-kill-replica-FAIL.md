# T17 chaos kill-replica: FAIL

Run mxt0r4rs. k6 `reserve-1000rps` at 1000 req/s for 100 s (summary: `20261218T1323-T17-kill-replica-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 99463 requests, failed 1.126%, reserve p99 475 ms (whole run, outages included), dropped iterations 316.
Witness: 11503 sends, 80 calls needed a retry, 0 of them had been applied before their answer was lost (the retry returned the stored response); 722 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"HTTP 503":103}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| kill api-1 | 15.0 | 14.9 | 34 / 3034 | 1.0 | 0.4 | 1.4 | 208 |
| kill api-2 | 40.0 | 13.9 | 0 / 3001 | - | 0.0 | 0.0 | 207 |
| kill api-3 | 65.0 | 14.7 | 69 / 3670 | 0.8 | 23.7 | 24.5 | 494 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 16 | 170 | 34 |
| 65 | 90 | 7 |
| 66 | 152 | 2 |
| 84 | 86 | 16 |
| 85 | 159 | 23 |
| 86 | 144 | 4 |
| 87 | 124 | 4 |
| 88 | 115 | 6 |
| 89 | 142 | 7 |

## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)

| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue | Postgres active backends by wait |
|---|---|---|---|
| 16 | 0 / 209 / 196 | 101 | LWLock:WALWrite 37, IO:WalSync 1 |
| 65 | 32 / 27 / 0 | 99 | LWLock:WALWrite 31, Lock:transactionid 6, IO:WalSync 1 |
| 66 | 34 / 28 / 0 | 74 | cpu 7, IO:WalSync 2, LWLock:WALWrite 1 |
| 84 | 41 / 27 / 21 | 97 | LWLock:WALWrite 15, cpu 6, Client:ClientRead 3 |
| 85 | 72 / 60 / 68 | 98 | LWLock:WALWrite 26, cpu 6, Lock:transactionid 2 |
| 86 | 38 / 39 / 48 | 96 | cpu 12, LWLock:WALWrite 10, IO:WalWrite 1 |
| 87 | 38 / 9 / 24 | 96 | LWLock:WALWrite 56, IO:WalSync 1 |
| 88 | 6 / 10 / 74 | 89 | cpu 17, LWLock:WALWrite 17, Lock:transactionid 2 |
| 89 | 27 / 49 / 42 | 101 | cpu 10, LWLock:BufferContent 6, IPC:ProcarrayGroupUpdate 3 |
| 90 | 3 / 0 / 1 | 43 | Lock:transactionid 10, cpu 6, LWLock:WALWrite 6 |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
ok   provider: re-sent answered calls get the stored response (idempotentReplay): 722 re-sent, 0 not a replay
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
ok   global: no wallet negative (balance, held, available, exposure), k6 players included: 0 of 33500 wallets
ok   global: every wallet equals opening + its ledger, k6 players included: 0 of 33500 wallets off the ledger
ok   global: no money movement applied twice (one ledger row per bet and kind, all bets): 0 duplicated (bet, kind) pairs
FAIL CA-2: k6 success rate above 99.5% through every replica kill: 98.874% of 99463 requests
FAIL CA-2: witness success rate above 99.5%: 99.105% of 11503 sends
FAIL recovery: every event ends with all requests succeeding within 10 s: kill api-1 1.4 s, kill api-2 0.0 s, kill api-3 24.5 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
