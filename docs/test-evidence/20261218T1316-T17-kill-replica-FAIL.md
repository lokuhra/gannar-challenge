# T17 chaos kill-replica: FAIL

Run mxt0g4e6. k6 `reserve-1000rps` at 1000 req/s for 100 s (summary: `20261218T1314-T17-kill-replica-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 98247 requests, failed 7.587%, reserve p99 629 ms (whole run, outages included), dropped iterations 448.
Witness: 12507 sends, 717 calls needed a retry, 5 of them had been applied before their answer was lost (the retry returned the stored response); 703 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"HTTP 503":1107}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| kill api-1 | 15.0 | 15.5 | 635 / 3690 | 0.0 | 13.7 | 13.7 | 607 |
| kill api-2 | 40.0 | 15.5 | 230 / 3232 | 0.4 | 13.9 | 14.3 | 620 |
| kill api-3 | 65.0 | 14.6 | 3 / 3605 | 10.8 | 0.1 | 10.9 | 186 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 1 | 114 | 23 |
| 2 | 160 | 15 |
| 3 | 117 | 32 |
| 4 | 162 | 10 |
| 5 | 124 | 3 |
| 6 | 120 | 2 |
| 7 | 123 | 40 |
| 8 | 169 | 26 |
| 9 | 135 | 1 |
| 10 | 148 | 10 |
| 11 | 95 | 3 |
| 12 | 150 | 27 |
| 13 | 142 | 26 |
| 14 | 129 | 21 |
| 15 | 142 | 60 |
| 16 | 238 | 66 |
| 17 | 144 | 32 |
| 18 | 163 | 30 |
| 19 | 142 | 9 |
| 20 | 145 | 26 |
| 21 | 126 | 33 |
| 22 | 182 | 51 |
| 23 | 154 | 38 |
| 24 | 154 | 38 |
| 25 | 162 | 21 |
| 26 | 134 | 47 |
| 27 | 193 | 122 |
| 28 | 257 | 62 |
| 40 | 93 | 25 |
| 41 | 179 | 75 |
| 42 | 183 | 8 |
| 51 | 112 | 14 |
| 52 | 159 | 61 |
| 53 | 207 | 43 |
| 54 | 137 | 4 |
| 75 | 104 | 3 |

## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)

| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue |
|---|---|---|
| 1 | 47 / 0 / 34 | 97 |
| 2 | 74 / 26 / 91 | 101 |
| 3 | 37 / 47 / 63 | 98 |
| 4 | 74 / 70 / 67 | 101 |
| 5 | 27 / 0 / 0 | 89 |
| 6 | 19 / 0 / 0 | 85 |
| 7 | 60 / 53 / 76 | 101 |
| 8 | 90 / 55 / 155 | 101 |
| 9 | 41 / 2 / 20 | 100 |
| 10 | 22 / 35 / 69 | 99 |
| 11 | 13 / 9 / 8 | 93 |
| 12 | 104 / 73 / 65 | 101 |
| 13 | 45 / 75 / 85 | 99 |
| 14 | 68 / 68 / 41 | 101 |
| 15 | 25 / 67 / 69 | 90 |
| 16 | 0 / 310 / 283 | 101 |
| 17 | 0 / 133 / 120 | 99 |
| 18 | 0 / 144 / 153 | 101 |
| 19 | 0 / 115 / 86 | 101 |
| 20 | 0 / 80 / 128 | 101 |
| 21 | 0 / 87 / 74 | 100 |
| 22 | 0 / 230 / 186 | 101 |
| 23 | 0 / 140 / 154 | 101 |
| 24 | 0 / 185 / 114 | 101 |
| 25 | 0 / 170 / 138 | 101 |
| 26 | 0 / 159 / 142 | 101 |
| 27 | 0 / 265 / 307 | 101 |
| 28 | 0 / 266 / 306 | 101 |
| 29 | 0 / 0 / 2 | 83 |
| 40 | 45 / 0 / 37 | 101 |
| 41 | 306 / 0 / 281 | 101 |
| 42 | 106 / 0 / 65 | 99 |
| 51 | 71 / 0 / 0 | 98 |
| 52 | 217 / 0 / 232 | 101 |
| 53 | 220 / 0 / 219 | 102 |
| 54 | 36 / 0 / 0 | 94 |
| 75 | 0 / 48 / 0 | 92 |
| 76 | 0 / 2 / 0 | 69 |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
ok   provider: re-sent answered calls get the stored response (idempotentReplay): 703 re-sent, 0 not a replay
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
ok   global: no wallet negative (balance, held, available, exposure), k6 players included: 0 of 21700 wallets
ok   global: every wallet equals opening + its ledger, k6 players included: 0 of 21700 wallets off the ledger
ok   global: no money movement applied twice (one ledger row per bet and kind, all bets): 0 duplicated (bet, kind) pairs
FAIL CA-2: k6 success rate above 99.5% through every replica kill: 92.413% of 98247 requests
FAIL CA-2: witness success rate above 99.5%: 91.149% of 12507 sends
FAIL recovery: every event ends with all requests succeeding within 10 s: kill api-1 13.7 s, kill api-2 14.3 s, kill api-3 10.9 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
