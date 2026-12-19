# Load test through the public URL (T61)

A k6 scenario that does what a browser does against the play host (`https://gannar.sealwise.org`), from a machine
outside the home network: Cloudflare, the tunnel, Caddy, the two web replicas (BFF), the API and PostgreSQL. It is
`loadtest/k6/src/public-load.ts`; its arithmetic is `loadtest/k6/src/public-plan.ts` (tested in
`loadtest/k6/test/public-plan.test.ts`). **This file is the tooling and the method.** One run was made from the owner's PC and passed
([report](test-evidence/20261219T0534-T61-public-load.md)); no saved run comes from a machine outside the home network.

## Provider API run (2026-12-19)

A second run drove the provider API, with the provider key, through Cloudflare and the tunnel
([`T61-provider-load-public-100rps-pass`](test-evidence/20261219T1336-T61-provider-load-public-100rps-pass.txt)). It used
`scripts/review-traffic.ts` (`--only load,reconciliation --players 100 --rps 100 --seconds 180`), not the k6 scenario
below. Result: 19,500 requests, 6,000 bets accepted, 1,500 retries answered as replays, p50 35 ms and p99 140 ms over all
requests, no 5xx, no 429 or 503, no unexpected answer, every final balance as the answers imply, and reconciliation `OK`
(164 wallets, 0 mismatches, 0 negative balances, 0 exposure breaches).

**It proves** that the public provider path holds about 100 req/s for 180 s with money exact. **It does not prove:**
1,000 req/s through the public URL; where the tunnel or the uplink saturates (the rate was fixed, not ramped up to a
limit); or a run from outside the home network, because the source machine shares that network's public IP with the
server. T61 therefore stays open.

## What one virtual user does

1. Logs in once as one of the fixed demo accounts, spread `player1..player5` by virtual user, and asks for the demo
   top-up (a no-op above 500.00). k6 keeps one cookie jar per virtual user, so the session cookie is reused.
2. Every iteration: `GET /api/demo/matches` (list), `GET /api/demo/match?matchId=` (open the event), then
   `POST /api/wallet/bet` on an upcoming match (phase `PRE`, open market) with a fresh key and the odds just read
   (the BFF refuses a price the player has not seen, T68), `GET /api/demo/bets?limit=5` (my bets) and, when the bet was
   accepted, `POST /api/wallet/settle` with the signed ticket. Stake is `1.00`.

Nothing here needs a secret: the demo accounts and their password are the public ones of the demo (D924). The provider
API and its key are not reachable from a browser, so this scenario never uses them.

## Why the rate is not 60 requests per second

The BFF limits each visitor address to **300 requests a minute per web replica** and **20 logins a minute per web
replica** (`apps/web/lib/player/limits.ts`, D913), and the API refuses more than 5 simultaneous logins of one account
from one address (D149). Caddy round-robins two web replicas, so one source address can send at most
**600 requests a minute, 10 a second, in total**. 60 req/s from one machine is a rate-limit test, not a load test.

The plan therefore stays at 80% of the limit at most, sign-in burst included:

| | |
|---|---|
| Default | 60 iterations a minute, 3 minutes |
| Requests | 5 per iteration, so 5 req/s, 900 in the run plus 2 per virtual user at start |
| Share of the per-replica limit | 160 of 300 a minute per replica: 53% |
| Virtual users | 5 pre-allocated, 10 at most (one login each, 5 accounts, at most 2 per account) |
| Ceiling | `--rate 92` (about 7.7 req/s); above that the runner refuses to start |

`public-plan.test.ts` reads `limits.ts` and fails if these numbers drift from the BFF's. To load the system harder
from outside, use several source addresses (several VMs, each with its own address and its own run), never a higher
rate from one.

## Thresholds

- `unexpected_errors` count == 0: every response that is not 200 or the documented 429 (5xx, 401, 403, 400, network).
- `http_req_duration{endpoint:bet}` p99 < 300 ms and `{endpoint:settle}` p99 < 300 ms.
- `rate_limited_share` < 1%: a few 429 are documented (another visitor behind the same address shares the budget); a
  run that is mostly refused measured the limiter and is not a result.

The latency includes the network of the source machine. Run it from a region close to the server for the verdict; from
farther away the p99 grows by the round trip and the threshold says so honestly.

## What it proves and what it does not

**Proves:** the public path (edge, tunnel, Caddy, BFF, API, database) answers a steady browser-like flow with no error
and p99 under the SLO on bet and settle; the bet, my-bets and settle routes work through the reviewer's own path; the
BFF limits protect the origin and never refuse a normal visitor.

**Does not prove:** the 1,000 req/s of the provider API (that is T16, on the local stack, with the provider key); how
the tunnel or the uplink saturate (one address cannot reach them behind the BFF limit); money consistency by itself
(read the reconciliation, below); behaviour under a crash (T17 chaos). It places `1.00` bets as the shared demo
players, so their balances and event liabilities move; the hourly demo reset puts them back.

## How to run it

Pick a machine outside the home network: a cloud VM, or a laptop on another network. It needs Docker and the
repository (or only the two script files).

With the repository and Node 24 on the machine:

```
node loadtest/run.ts public --url https://gannar.sealwise.org --rate 60 --duration 3m
```

With only Docker (the k6 image is pinned by digest, the same as T16; `loadtest/k6/src` is mounted read-only):

```
docker run --rm \
  -v "$PWD/loadtest/k6/src:/scripts:ro" -v "$PWD/out:/out" \
  -e BASE_URL=https://gannar.sealwise.org -e LOAD_RATE=60 -e LOAD_DURATION=3m -e EVIDENCE_PREFIX=public-load \
  grafana/k6@sha256:3d8e5c7f1d53ec59408c2ffbd9943602a0985ffcbd4a2430ec00f3ffca89796e \
  run --quiet /scripts/public-load.ts
```

`LOAD_RATE` is iterations a minute and is not checked in this form: keep it at 92 or below (the `node` command checks
it). Exit code 99 means a threshold was crossed. No credential is passed; `DEMO_PASSWORD` exists only to follow a
rotation of the demo password.

## What to save

- The `<stamp>-T61-public-load.md` note and `<stamp>-T61-public-load-summary.json` (the `node` command writes both in
  `docs/test-evidence/`; with `docker run` the JSON is `out/public-load-summary.json`).
- The source: provider, region, public IP range, and the date and time with its zone, so a reviewer can tell the path.
- The back-office reconciliation read right after the run (`/backoffice`, reconciliation: `OK`, no negative balance, no
  cap breach), and the status counts of the run's 200s, 429s and errors from the note.
- Anything unusual: a 429 on login, a refused bet (the risk engine may reject some, which is a decision and not an
  error), a Cloudflare challenge.

Do not run it against the origin without the owner's agreement on the source machine and the time window (T61), and keep
clear of the hourly demo reset (D151), which changes the players' balances and limits under the run.
