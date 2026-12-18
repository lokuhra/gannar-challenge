# T17 chaos restart-stack: PASS

Run mxt1kw7f. k6 `reserve-1000rps` at 880 req/s for 100 s (summary: `20261218T1346-T17-restart-stack-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 65756 requests, failed 24.171%, reserve p99 5034 ms (whole run, outages included), dropped iterations 16540.
Witness: 20675 sends, 1825 calls needed a retry, 20 of them had been applied before their answer was lost (the retry returned the stored response); 481 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"TypeError: fetch failed":6346,"HTTP 503":2591,"TimeoutError: The operation was aborted due to timeout":338}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| restart postgres | 20.0 | 12.7 | 2170 / 6370 | 0.3 | 13.9 | 14.2 | 3167 |
| restart whole stack | 55.0 | 19.2 | 7105 / 11907 | 0.4 | 18.6 | 18.9 | 2646 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 20 | 66 | 29 |
| 21 | 40 | 40 |
| 22 | 40 | 40 |
| 23 | 40 | 40 |
| 24 | 40 | 40 |
| 25 | 65 | 65 |
| 26 | 81 | 81 |
| 27 | 77 | 61 |
| 28 | 82 | 62 |
| 29 | 79 | 51 |
| 30 | 95 | 66 |
| 31 | 382 | 283 |
| 32 | 979 | 661 |
| 33 | 1029 | 594 |
| 34 | 798 | 57 |
| 55 | 106 | 63 |
| 56 | 136 | 136 |
| 57 | 50 | 50 |
| 58 | 40 | 40 |
| 59 | 422 | 422 |
| 60 | 342 | 342 |
| 61 | 380 | 380 |
| 62 | 419 | 419 |
| 63 | 433 | 433 |
| 64 | 478 | 478 |
| 65 | 520 | 520 |
| 66 | 582 | 582 |
| 67 | 618 | 618 |
| 68 | 655 | 655 |
| 69 | 680 | 680 |
| 70 | 707 | 598 |
| 71 | 473 | 197 |
| 72 | 79 | 33 |
| 73 | 1496 | 459 |

## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)

| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue | Postgres active backends by wait |
|---|---|---|---|
| 31 | 430 / 517 / 452 | 102 | LWLock:BufferContent 22, cpu 8, Lock:transactionid 3 |
| 32 | 363 / 0 / 276 | 101 | cpu 3, Client:ClientRead 2, LWLock:WALWrite 2 |
| 33 | 888 / 1043 / 777 | 101 | LWLock:WALWrite 9, cpu 8, LWLock:WALInsert 4 |
| 34 | 71 / 87 / 98 | 101 | LWLock:WALInsert 20, cpu 6, LWLock:BufferContent 3 |
| 73 | 151 / 207 / 159 | 101 | cpu 9, Client:ClientRead 2, LWLock:WALWrite 2 |
| 74 | 84 / 80 / 78 | 71 |  |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
ok   provider: re-sent answered calls get the stored response (idempotentReplay): 481 re-sent, 0 not a replay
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
ok   global: no wallet negative (balance, held, available, exposure), k6 players included: 0 of 5900 wallets
ok   global: every wallet equals opening + its ledger, k6 players included: 0 of 5900 wallets off the ledger
ok   global: no money movement applied twice (one ledger row per bet and kind, all bets): 0 duplicated (bet, kind) pairs
ok   recovery: every event ends with all requests succeeding within 60 s: restart postgres 14.2 s, restart whole stack 18.9 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
