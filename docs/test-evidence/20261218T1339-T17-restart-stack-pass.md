# T17 chaos restart-stack: PASS

Run mxt18w5m. k6 `reserve-1000rps` at 880 req/s for 100 s (summary: `20261218T1337-T17-restart-stack-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 66080 requests, failed 23.207%, reserve p99 5068 ms (whole run, outages included), dropped iterations 16363.
Witness: 20220 sends, 1816 calls needed a retry, 26 of them had been applied before their answer was lost (the retry returned the stored response); 482 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"TypeError: fetch failed":6238,"HTTP 503":2762,"TimeoutError: The operation was aborted due to timeout":298}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| restart postgres | 20.0 | 13.3 | 1829 / 6029 | 0.3 | 13.7 | 14.1 | 2764 |
| restart whole stack | 55.0 | 18.9 | 6991 / 11794 | 0.3 | 18.4 | 18.6 | 2564 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 20 | 67 | 27 |
| 21 | 41 | 41 |
| 22 | 40 | 40 |
| 23 | 40 | 40 |
| 24 | 40 | 40 |
| 25 | 64 | 64 |
| 26 | 79 | 79 |
| 27 | 79 | 64 |
| 28 | 81 | 67 |
| 29 | 81 | 58 |
| 30 | 94 | 65 |
| 31 | 451 | 275 |
| 32 | 996 | 640 |
| 33 | 971 | 321 |
| 34 | 491 | 8 |
| 55 | 104 | 73 |
| 56 | 133 | 133 |
| 57 | 51 | 51 |
| 58 | 40 | 40 |
| 59 | 458 | 458 |
| 60 | 337 | 337 |
| 61 | 365 | 365 |
| 62 | 407 | 407 |
| 63 | 453 | 453 |
| 64 | 492 | 492 |
| 65 | 528 | 528 |
| 66 | 599 | 599 |
| 67 | 589 | 589 |
| 68 | 656 | 656 |
| 69 | 683 | 683 |
| 70 | 694 | 470 |
| 71 | 350 | 95 |
| 72 | 248 | 106 |
| 73 | 1716 | 456 |

## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)

| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue | Postgres active backends by wait |
|---|---|---|---|
| 31 | 457 / 480 / 463 | 101 | cpu 8, Client:ClientRead 2, LWLock:WALWrite 2 |
| 32 | 561 / 618 / 464 | 101 | LWLock:WALWrite 48, cpu 1, IO:WalSync 1 |
| 33 | 397 / 349 / 373 | 101 | LWLock:WALWrite 34, cpu 5, LWLock:WALInsert 4 |
| 34 | 0 / 5 / 21 | 39 | cpu 6, LWLock:WALWrite 6, Client:ClientRead 5 |
| 72 | 23 / 37 / 32 | 101 | cpu 9, LWLock:WALWrite 9, IO:WalSync 1 |
| 73 | 201 / 219 / 241 | 98 | cpu 2, IO:WalSync 1 |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
ok   provider: re-sent answered calls get the stored response (idempotentReplay): 482 re-sent, 0 not a replay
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
ok   recovery: every event ends with all requests succeeding within 60 s: restart postgres 14.1 s, restart whole stack 18.6 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
