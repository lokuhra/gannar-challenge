# T17 chaos replica-down: FAIL

Run mxtqo6kn. k6 `reserve-1000rps` at 880 req/s for 100 s (summary: `20261219T0129-T17-replica-down-k6-summary.json`) plus a witness provider of 40 bets/s (3800 bets, 950 players, 3 calls each, retrying with the same keys).

k6: 86848 requests, failed 1.891%, reserve p99 1206 ms (whole run, outages included), dropped iterations 784.
Witness: 11750 sends, 205 calls needed a retry, 0 of them had been applied before their answer was lost (the retry returned the stored response); 241 answered calls around the events re-sent at the end (checkpoint window).
Unanswered sends by reason: {"HTTP 503":350}

## Events (witness timeline; times in seconds after the load started)

| Event | At | Down for | Failed / sent (to next event) | First error after | Error window | Recovery (event to last error) | p99 of successes (ms) |
|---|---|---|---|---|---|---|---|
| kill api-1 | 20.0 | 79.9 | 350 / 9353 | 58.9 | 14.4 | 73.3 | 1143 |

Error window = first to last failed request. Recovery = event start to the last failed request. Both measured at the client, through the load balancer, including the provider's own retries.

## Seconds with failed requests (witness)

| Second | Sent | Failed |
|---|---|---|
| 78 | 102 | 3 |
| 79 | 158 | 21 |
| 88 | 101 | 39 |
| 89 | 161 | 86 |
| 90 | 192 | 83 |
| 91 | 217 | 61 |
| 92 | 181 | 48 |
| 93 | 174 | 9 |

## Load shed by the replicas (503 OVERLOADED, from each replica /metrics every 500 ms)

| Second | Shed by api-1 / api-2 / api-3 | Peak pool queue | Postgres active backends by wait |
|---|---|---|---|
| 79 | 0 / 72 / 67 | 300 | cpu 4, LWLock:WALWrite 3, Client:ClientRead 2 |
| 80 | 0 / 5 / 10 | 274 | cpu 4, Client:ClientRead 1, IO:WalSync 1 |
| 88 | 0 / 62 / 56 | 300 | LWLock:WALWrite 26, cpu 3, LWLock:BufferContent 2 |
| 89 | 0 / 238 / 205 | 301 | LWLock:WALWrite 8, cpu 5, IO:WalSync 1 |
| 90 | 0 / 246 / 249 | 301 | LWLock:LockManager 11, cpu 9, LWLock:WALWrite 6 |
| 91 | 0 / 137 / 155 | 301 | LWLock:WALWrite 24, cpu 6, Lock:transactionid 3 |
| 92 | 0 / 172 / 175 | 301 | cpu 10, LWLock:WALWrite 7, Client:ClientRead 2 |
| 93 | 0 / 73 / 70 | 297 | LWLock:WALWrite 24, cpu 6, Client:ClientRead 4 |

## Verdict

```
ok   provider: every call answered: 0 unanswered
ok   provider: no call refused: none
ok   provider: re-sent answered calls get the stored response (idempotentReplay): 241 re-sent, 0 not a replay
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
FAIL CA-2: k6 success rate at least 100.0% through every replica kill: 98.109% of 86848 requests
FAIL CA-6: reserve p99 under 300 ms over the whole run: 1206 ms
FAIL CA-2: witness success rate above 99.5%: 97.021% of 11750 sends
FAIL recovery: every event ends with all requests succeeding within 10 s: kill api-1 73.3 s
```

Server reconciliation: {"status":"OK","mismatches":0,"negativeBalances":0,"exposureBreaches":0}

## What this proves and what it does not

Proves: with SIGKILLs under 1,000 req/s, no money is lost or applied twice for the witness (exact two-sided reconciliation: provider expectation vs wallet, per player), every wallet of the database (k6 players too) equals its ledger, none is negative, no exposure cap is breached, and a result whose answer died with the replica is answered with the stored response when re-sent.
Does not prove: k6 keeps no record of what it sent, so for its players the guarantee is internal consistency (ledger = wallet, no duplicates, no breach), not a comparison against what the provider expected. The kills are `docker kill` of containers on one host, not a network partition or a disk failure.
