# T17 chaos kill-replica: FAIL

Run mxsz833d. k6 `reserve-1000rps` at 1000 req/s for 40 s (summary: `20261218T1240-T17-kill-replica-k6-summary.json`) plus a witness provider of 40 bets/s (1400 bets, 350 players, 3 calls each, retrying with the same keys).

k6: 34052 requests, failed 20.586%, reserve p99 6452 ms (whole run, outages included), dropped iterations 4062.
Witness: 6495 sends, 1030 calls needed a retry, 31 of them had been applied before their answer was lost (the retry returned the stored response); 238 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"HTTP 503":2006,"TimeoutError: The operation was aborted due to timeout":289}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| kill api-1 | 15.0 | 14.9 | 2295 / 4696 | 0.3 | 18.3 | 18.6 | 4517 |
| kill api-2 | 40.0 | 13.6 | 0 / 0 | - | 0.0 | 0.0 | 0 |
| kill api-3 | 65.0 | 13.4 | 0 / 0 | - | 0.0 | 0.0 | 0 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 15 | 88 | 18 |
| 16 | 40 | 40 |
| 17 | 40 | 40 |
| 18 | 40 | 40 |
| 19 | 40 | 40 |
| 20 | 55 | 54 |
| 21 | 80 | 72 |
| 22 | 78 | 66 |
| 23 | 82 | 59 |
| 24 | 80 | 57 |
| 25 | 103 | 80 |
| 26 | 594 | 456 |
| 27 | 780 | 503 |
| 28 | 639 | 298 |
| 29 | 487 | 216 |
| 30 | 527 | 150 |
| 31 | 404 | 51 |
| 32 | 181 | 26 |
| 33 | 209 | 29 |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
ok   provider: re-sent answered calls get the stored response (idempotentReplay): 238 re-sent, 0 not a replay
ok   server reconciliation (GET /v1/backoffice/reconciliation) is clean: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}
ok   wallet: balance = opening + sum(ledger), held = sum(ledger holds): 0 of 350 wallets off the ledger
ok   wallet: no negative balance, held or available: 0 negative
ok   wallet: no money movement applied twice (one ledger row per bet and kind): 0 duplicated (bet, kind) pairs
ok   wallet: every bet settled once with the provider result: open 0, settled {"WON":647,"LOST":705,"VOID":48}, expected WON 647 LOST 705 VOID 48
ok   wallet: payouts paid exactly once (sum and per bet): paid 2947.90, expected 2947.90, 0 bets off
ok   wallet: one stored answer per operation key (SETTLE and DEBIT): SETTLE 1400, DEBIT 1400, expected 1400 each
ok   liability: player exposure, holds and event liability back to zero: 0 wallets with exposure or holds, event liability 0.00
ok   nothing parked or dead-lettered: 0 rows
ok   two-sided: every wallet equals the provider expectation and holds nothing: 0 of 350 players differ; total expected 35207.90, wallets 35207.90
ok   global: no wallet negative (balance, held, available, exposure), k6 players included: 0 of 2350 wallets
ok   global: every wallet equals opening + its ledger, k6 players included: 0 of 2350 wallets off the ledger
ok   global: no money movement applied twice (one ledger row per bet and kind, all bets): 0 duplicated (bet, kind) pairs
FAIL CA-2: k6 success rate above 99.5% through every replica kill: 79.414% of 34052 requests
FAIL CA-2: witness success rate above 99.5%: 64.665% of 6495 sends
FAIL recovery: every event ends with all requests succeeding within 10 s: kill api-1 18.6 s, kill api-2 0.0 s, kill api-3 0.0 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
