# T17 chaos kill-replica: FAIL

Run mxtqilqd. k6 `reserve-1000rps` at 880 req/s for 100 s (summary: `20261219T0124-T17-kill-replica-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 87097 requests, failed 0.902%, reserve p99 945 ms (whole run, outages included), dropped iterations 673.
Witness: 11516 sends, 85 calls needed a retry, 0 of them had been applied before their answer was lost (the retry returned the stored response); 703 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"HTTP 503":116}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| kill api-1 | 15.0 | 14.9 | 0 / 2935 | - | 0.0 | 0.0 | 716 |
| kill api-2 | 40.0 | 14.7 | 116 / 3182 | 1.0 | 4.6 | 5.7 | 1038 |
| kill api-3 | 65.0 | 14.9 | 0 / 3603 | - | 0.0 | 0.0 | 286 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 41 | 142 | 43 |
| 42 | 154 | 34 |
| 43 | 155 | 15 |
| 44 | 138 | 20 |
| 45 | 147 | 4 |

## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)

| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue | Postgres active backends by wait |
|---|---|---|---|
| 41 | 79 / 0 / 172 | 301 | cpu 11, LWLock:WALWrite 10, IO:WalSync 1 |
| 42 | 77 / 0 / 188 | 301 | LWLock:WALWrite 31, cpu 2, IO:WalSync 1 |
| 43 | 80 / 0 / 72 | 301 | cpu 5, Client:ClientRead 2, IO:WalSync 1 |
| 44 | 136 / 0 / 39 | 297 | LWLock:WALWrite 27, cpu 4, Client:ClientRead 1 |
| 45 | 33 / 0 / 26 | 298 | cpu 9, LWLock:WALWrite 5, IO:WalSync 1 |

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
ok   risk counters: no event left in the outbox, every reserve and every WON/LOST settle counted once: pending 0, reserves counted 3800 of 3800, settles counted 3642 of 3642
ok   nothing parked or dead-lettered: 0 rows
ok   two-sided: every wallet equals the provider expectation and holds nothing: 0 of 950 players differ; total expected 95536.13, wallets 95536.13
ok   global: no wallet negative (balance, held, available, exposure), k6 players included: 0 of 2950 wallets
ok   global: every wallet equals opening + its ledger, k6 players included: 0 of 2950 wallets off the ledger
ok   global: no money movement applied twice (one ledger row per bet and kind, all bets): 0 duplicated (bet, kind) pairs
FAIL CA-2: k6 success rate at least 100.0% through every replica kill: 99.098% of 87097 requests
FAIL CA-6: reserve p99 under 300 ms over the whole run: 945 ms
FAIL CA-2: witness success rate above 99.5%: 98.993% of 11516 sends
ok   recovery: every event ends with all requests succeeding within 10 s: kill api-1 0.0 s, kill api-2 5.7 s, kill api-3 0.0 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
