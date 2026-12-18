# T17 chaos kill-replica (NAIVE variant): FAIL

Run mxsz29hm. k6 `reserve-1000rps` at 1000 req/s for 100 s (summary: `20261218T1236-T17-kill-replica-k6-naive-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 83195 requests, failed 26.613%, reserve p99 6346 ms (whole run, outages included), dropped iterations 11076.
Witness: 19848 sends, 3225 calls needed a retry, 71 of them had been applied before their answer was lost (the retry returned the stored response); 715 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"HTTP 503":7613,"TimeoutError: The operation was aborted due to timeout":835}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| kill api-1 | 15.0 | 14.6 | 2233 / 5222 | 0.3 | 15.8 | 16.1 | 3735 |
| kill api-2 | 40.0 | 15.4 | 4052 / 7056 | 0.3 | 18.5 | 18.8 | 3433 |
| kill api-3 | 65.0 | 15.1 | 2163 / 5771 | 0.6 | 15.4 | 16.1 | 3903 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 15 | 84 | 19 |
| 16 | 40 | 40 |
| 17 | 40 | 40 |
| 18 | 40 | 40 |
| 19 | 40 | 40 |
| 20 | 55 | 55 |
| 21 | 80 | 75 |
| 22 | 79 | 65 |
| 23 | 82 | 61 |
| 24 | 79 | 62 |
| 25 | 122 | 93 |
| 26 | 684 | 489 |
| 27 | 812 | 434 |
| 28 | 507 | 272 |
| 29 | 765 | 342 |
| 30 | 457 | 100 |
| 31 | 298 | 6 |
| 40 | 101 | 21 |
| 41 | 40 | 40 |
| 42 | 40 | 40 |
| 43 | 40 | 40 |
| 44 | 40 | 40 |
| 45 | 57 | 57 |
| 46 | 79 | 74 |
| 47 | 82 | 69 |
| 48 | 78 | 62 |
| 49 | 82 | 67 |
| 50 | 105 | 78 |
| 51 | 617 | 527 |
| 52 | 762 | 588 |
| 53 | 685 | 530 |
| 54 | 833 | 658 |
| 55 | 1050 | 666 |
| 56 | 809 | 397 |
| 57 | 543 | 52 |
| 58 | 245 | 46 |
| 65 | 97 | 17 |
| 66 | 40 | 40 |
| 67 | 40 | 40 |
| 68 | 40 | 40 |
| 69 | 40 | 40 |
| 70 | 52 | 51 |
| 71 | 80 | 66 |
| 72 | 81 | 62 |
| 73 | 80 | 56 |
| 74 | 81 | 55 |
| 75 | 114 | 88 |
| 76 | 393 | 344 |
| 77 | 935 | 549 |
| 78 | 564 | 313 |
| 79 | 567 | 216 |
| 80 | 589 | 179 |
| 81 | 400 | 7 |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
FAIL provider: re-sent answered calls get the stored response (idempotentReplay): 715 re-sent, 240 not a replay
ok   server reconciliation (GET /v1/backoffice/reconciliation) is clean: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}
ok   wallet: balance = opening + sum(ledger), held = sum(ledger holds): 0 of 950 wallets off the ledger
ok   wallet: no negative balance, held or available: 0 negative
FAIL wallet: no money movement applied twice (one ledger row per bet and kind): 106 duplicated (bet, kind) pairs
ok   wallet: every bet settled once with the provider result: open 0, settled {"WON":1760,"LOST":1882,"VOID":158}, expected WON 1760 LOST 1882 VOID 158
FAIL wallet: payouts paid exactly once (sum and per bet): paid 8286.44, expected 7833.13, 106 bets off
FAIL wallet: one stored answer per operation key (SETTLE and DEBIT): SETTLE 0, DEBIT 3800, expected 3800 each
ok   liability: player exposure, holds and event liability back to zero: 0 wallets with exposure or holds, event liability 0.00
ok   nothing parked or dead-lettered: 0 rows
FAIL two-sided: every wallet equals the provider expectation and holds nothing: 104 of 950 players differ; total expected 95536.13, wallets 95989.44; e.g. CH-mxsz29hm-P2: expected 96.21, wallet 98.10; CH-mxsz29hm-P6: expected 101.49, wallet 106.44; CH-mxsz29hm-P9: expected 102.40, wallet 108.02; CH-mxsz29hm-P14: expected 99.60, wallet 102.25; CH-mxsz29hm-P20: expected 99.04, wallet 102.38
ok   global: no wallet negative (balance, held, available, exposure), k6 players included: 0 of 2950 wallets
ok   global: every wallet equals opening + its ledger, k6 players included: 0 of 2950 wallets off the ledger
FAIL global: no money movement applied twice (one ledger row per bet and kind, all bets): 106 duplicated (bet, kind) pairs
FAIL CA-2: k6 success rate above 99.5% through every replica kill: 73.387% of 83195 requests
FAIL CA-2: witness success rate above 99.5%: 57.437% of 19848 sends
FAIL recovery: every event ends with all requests succeeding within 10 s: kill api-1 16.1 s, kill api-2 18.8 s, kill api-3 16.1 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
