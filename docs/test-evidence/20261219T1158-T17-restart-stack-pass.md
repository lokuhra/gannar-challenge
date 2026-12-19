# T17 chaos restart-stack: PASS

Run mxud29pt. k6 `reserve-1000rps` at 880 req/s for 100 s (summary: `20261219T1155-T17-restart-stack-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 77583 requests, failed 21.037%, reserve p99 5043 ms (whole run, outages included), dropped iterations 6369.
Witness: 18870 sends, 1755 calls needed a retry, 76 of them had been applied before their answer was lost (the retry returned the stored response); 483 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"TypeError: fetch failed":4836,"HTTP 503":2050,"TimeoutError: The operation was aborted due to timeout":584}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| restart postgres | 20.0 | 18.9 | 2210 / 6411 | 0.3 | 18.2 | 18.5 | 4300 |
| restart whole stack | 55.0 | 17.5 | 5260 / 10062 | 0.3 | 16.6 | 16.9 | 3250 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 20 | 67 | 31 |
| 21 | 39 | 39 |
| 22 | 41 | 41 |
| 23 | 40 | 40 |
| 24 | 40 | 40 |
| 25 | 63 | 63 |
| 26 | 80 | 80 |
| 27 | 80 | 80 |
| 28 | 81 | 81 |
| 29 | 78 | 78 |
| 30 | 96 | 77 |
| 31 | 121 | 77 |
| 32 | 121 | 55 |
| 33 | 118 | 44 |
| 34 | 127 | 41 |
| 35 | 386 | 275 |
| 36 | 750 | 439 |
| 37 | 1233 | 570 |
| 38 | 725 | 59 |
| 55 | 109 | 76 |
| 56 | 157 | 157 |
| 57 | 217 | 217 |
| 58 | 251 | 251 |
| 59 | 298 | 298 |
| 60 | 335 | 335 |
| 61 | 368 | 368 |
| 62 | 392 | 392 |
| 63 | 464 | 464 |
| 64 | 493 | 493 |
| 65 | 506 | 506 |
| 66 | 578 | 578 |
| 67 | 612 | 612 |
| 68 | 549 | 129 |
| 69 | 131 | 5 |
| 70 | 327 | 9 |
| 71 | 1065 | 370 |

## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)

| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue | Postgres active backends by wait |
|---|---|---|---|
| 35 | 344 / 235 / 230 | 298 | cpu 3 |
| 36 | 456 / 471 / 540 | 302 | cpu 14, LWLock:WALWrite 7, IO:WalSync 1 |
| 37 | 413 / 395 / 524 | 301 | LWLock:WALInsert 15, cpu 8, Client:ClientRead 3 |
| 38 | 65 / 62 / 52 | 301 | cpu 9, LWLock:WALInsert 3, Client:ClientRead 2 |
| 71 | 225 / 205 / 174 | 301 | cpu 9, Client:ClientRead 2, LWLock:WALWrite 1 |
| 72 | 44 / 21 / 23 | 279 | LWLock:WALWrite 15, LWLock:BufferContent 7, cpu 6 |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
ok   provider: re-sent answered calls get the stored response (idempotentReplay): 483 re-sent, 0 not a replay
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
ok   global: no wallet negative (balance, held, available, exposure), k6 players included: 0 of 8855 wallets
ok   global: every wallet equals opening + its ledger, k6 players included: 0 of 8855 wallets off the ledger
ok   global: no money movement applied twice (one ledger row per bet and kind, all bets): 0 duplicated (bet, kind) pairs
ok   recovery: every event ends with all requests succeeding within 60 s: restart postgres 18.5 s, restart whole stack 16.9 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
