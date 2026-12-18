# T17 chaos restart-stack: PASS

Run mxszdhfc. k6 `reserve-1000rps` at 1000 req/s for 100 s (summary: `20261218T1244-T17-restart-stack-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 88185 requests, failed 24.844%, reserve p99 5032 ms (whole run, outages included), dropped iterations 6724.
Witness: 21738 sends, 2594 calls needed a retry, 45 of them had been applied before their answer was lost (the retry returned the stored response); 474 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"TypeError: fetch failed":5220,"HTTP 503":4606,"TimeoutError: The operation was aborted due to timeout":512}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| restart postgres | 20.0 | 18.3 | 2916 / 7111 | 0.3 | 17.7 | 18.0 | 3832 |
| restart whole stack | 55.0 | 18.1 | 7422 / 12228 | 0.4 | 25.6 | 26.0 | 2795 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 20 | 65 | 29 |
| 21 | 40 | 40 |
| 22 | 40 | 40 |
| 23 | 40 | 40 |
| 24 | 40 | 40 |
| 25 | 65 | 65 |
| 26 | 80 | 80 |
| 27 | 79 | 79 |
| 28 | 80 | 78 |
| 29 | 80 | 67 |
| 30 | 96 | 77 |
| 31 | 121 | 84 |
| 32 | 121 | 73 |
| 33 | 278 | 233 |
| 34 | 918 | 556 |
| 35 | 945 | 565 |
| 36 | 911 | 464 |
| 37 | 831 | 306 |
| 55 | 100 | 48 |
| 56 | 175 | 175 |
| 57 | 206 | 206 |
| 58 | 246 | 246 |
| 59 | 297 | 297 |
| 60 | 318 | 318 |
| 61 | 359 | 359 |
| 62 | 409 | 409 |
| 63 | 438 | 438 |
| 64 | 496 | 496 |
| 65 | 500 | 500 |
| 66 | 574 | 574 |
| 67 | 596 | 596 |
| 68 | 655 | 589 |
| 69 | 451 | 236 |
| 70 | 81 | 44 |
| 71 | 727 | 504 |
| 72 | 1236 | 787 |
| 73 | 1142 | 426 |
| 74 | 582 | 52 |
| 75 | 217 | 45 |
| 76 | 143 | 2 |
| 77 | 141 | 2 |
| 78 | 99 | 12 |
| 79 | 125 | 31 |
| 80 | 182 | 30 |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
ok   provider: re-sent answered calls get the stored response (idempotentReplay): 474 re-sent, 0 not a replay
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
ok   global: no wallet negative (balance, held, available, exposure), k6 players included: 0 of 8250 wallets
ok   global: every wallet equals opening + its ledger, k6 players included: 0 of 8250 wallets off the ledger
ok   global: no money movement applied twice (one ledger row per bet and kind, all bets): 0 duplicated (bet, kind) pairs
ok   recovery: every event ends with all requests succeeding within 60 s: restart postgres 18.0 s, restart whole stack 26.0 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
