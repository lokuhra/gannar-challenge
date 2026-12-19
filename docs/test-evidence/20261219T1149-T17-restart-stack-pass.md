# T17 chaos restart-stack: PASS

Run mxucrtg9. k6 `reserve-1000rps` at 880 req/s for 100 s (summary: `20261219T1147-T17-restart-stack-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 77389 requests, failed 21.937%, reserve p99 5068 ms (whole run, outages included), dropped iterations 6410.
Witness: 19023 sends, 1742 calls needed a retry, 70 of them had been applied before their answer was lost (the retry returned the stored response); 479 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"TypeError: fetch failed":4801,"HTTP 503":2158,"TimeoutError: The operation was aborted due to timeout":664}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| restart postgres | 20.0 | 17.3 | 2475 / 6676 | 0.3 | 18.5 | 18.8 | 4280 |
| restart whole stack | 55.0 | 17.5 | 5148 / 9950 | 0.3 | 16.4 | 16.7 | 3269 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 20 | 67 | 29 |
| 21 | 40 | 40 |
| 22 | 40 | 40 |
| 23 | 40 | 40 |
| 24 | 40 | 40 |
| 25 | 65 | 65 |
| 26 | 80 | 80 |
| 27 | 79 | 79 |
| 28 | 80 | 80 |
| 29 | 79 | 79 |
| 30 | 97 | 95 |
| 31 | 121 | 88 |
| 32 | 117 | 73 |
| 33 | 123 | 64 |
| 34 | 118 | 62 |
| 35 | 253 | 187 |
| 36 | 763 | 436 |
| 37 | 1201 | 705 |
| 38 | 945 | 193 |
| 55 | 105 | 67 |
| 56 | 166 | 166 |
| 57 | 216 | 216 |
| 58 | 255 | 255 |
| 59 | 281 | 281 |
| 60 | 332 | 332 |
| 61 | 362 | 362 |
| 62 | 413 | 413 |
| 63 | 455 | 455 |
| 64 | 488 | 488 |
| 65 | 522 | 522 |
| 66 | 581 | 581 |
| 67 | 609 | 609 |
| 68 | 519 | 97 |
| 69 | 124 | 19 |
| 70 | 400 | 14 |
| 71 | 934 | 271 |

## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)

| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue | Postgres active backends by wait |
|---|---|---|---|
| 35 | 0 / 297 / 183 | 301 | LWLock:WALInsert 45, cpu 6, Lock:transactionid 1 |
| 36 | 702 / 379 / 0 | 300 | cpu 6, Client:ClientRead 2, LWLock:WALWrite 2 |
| 37 | 599 / 628 / 1021 | 300 | cpu 7, Client:ClientRead 2, IO:WalSync 1 |
| 38 | 137 / 152 / 167 | 298 | LWLock:WALInsert 38, cpu 6, Client:ClientRead 2 |
| 71 | 189 / 193 / 229 | 301 | Client:ClientRead 6, cpu 4, LWLock:WALInsert 3 |
| 72 | 8 / 3 / 2 | 270 | LWLock:WALWrite 14, cpu 5, Client:ClientRead 4 |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
ok   provider: re-sent answered calls get the stored response (idempotentReplay): 479 re-sent, 0 not a replay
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
ok   recovery: every event ends with all requests succeeding within 60 s: restart postgres 18.8 s, restart whole stack 16.7 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
