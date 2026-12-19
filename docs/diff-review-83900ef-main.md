# Differential review: `83900ef..main` (what changes in production)

Date: 2026-12-19. Reviewer: lane A, agent 1. Base `83900ef` (what the public demo runs), head `main` `01027e5`
(this branch merged with it at `f71a0e8`, only T61 tooling differs). 467 files changed; read in full: the
three pending migrations, `apps/api/src/{wallet,demo,backoffice/auth,backoffice/operations}`,
`apps/web/lib/player/handlers.ts`, `infra/prod/bosgame/deploy.sh`, the Caddyfile and the prod compose. Screens,
the simulator and the docs were not reviewed. Nothing heavy was run: one DB test file only.

## Result

**No High finding.** No path to a duplicated charge, a negative balance or a risk rule passed was found in the
changed code or in the way it reaches production. Four Medium and four Low/Info points below. The one gap in
the evidence (migrations only ever ran on an empty database) is closed by a new test that upgrades a database
that holds data: `apps/api/test/db/prod-upgrade-data.test.ts`, green, saved as
[`20261219T0451-review-83900ef-prod-upgrade-data-pass.txt`](test-evidence/20261219T0451-review-83900ef-prod-upgrade-data-pass.txt)
(first run red only because of an untyped SQL parameter in the test itself).

## What is pending in production, and a correction

The brief said players `player1..player5` do not exist yet and asked to check migrations 3000 to 4200. At
`83900ef` the tree already holds `1766016003000_demo-player-accounts.sql` and `…3100_player-sessions-and-topups.sql`
(`git ls-tree 83900ef`), and `prod-upgrade.test.ts` lists them as applied (`LAST_IN_PRODUCTION = …3100`).
So **pending are 4000, 4100 and 4200**; 2999 only changed a comment (node-pg-migrate does not checksum applied
files). If the live `pgmigrations` table really lacks 3000, the deploy would apply it first, in the same
transaction: it fails loudly (`RAISE EXCEPTION`) if any of the five ids is taken, otherwise inserts five USD
wallets of 1000.00. Confirm with `SELECT name FROM pgmigrations ORDER BY id DESC LIMIT 3` on the host before the
deploy (I cannot reach it).

## Migrations, in one transaction, on production data

| Migration | One transaction? | Data in prod | Verdict |
|---|---|---|---|
| `4000_fixture-schedule` | Yes: two `CREATE OR REPLACE` of `IMMUTABLE` SQL functions, same signatures | No rows touched. `closed_events` rows of old instances keep their (huge) old numbers and never match a new instance; they are inert | OK |
| `4100_prefixture-bets…` | Yes: new table, `apply_backoffice_grants()` (defined at 2999), one `INSERT … SELECT`, six functions whose bodies only reference objects created above or earlier | Open bets (`RESERVED`/`DEBITED`) with an `LM-` leg are marked; settled bets, `M-` and foreign ids are not. Wallets, held and exposure are not touched | OK (test) |
| `4200_refused-results` | Yes **as it is on main**: `ADD VALUE IF NOT EXISTS`, the new label is only *used* inside a plpgsql body (`claim_operation`, checked at first call, after commit) and as `reason::text = …` in the `LANGUAGE sql` body (checked at creation) | None | OK (this is the fix of `e5307b6`; the earlier text of `a601b7d` compared the enum directly and failed at creation) |

Checked beyond "it applies":

- `wallet_reserve_core` of 4100 differs from the live one (`wallet_reserve` of 1400, renamed in 2100) by exactly one
  added predicate (`demo_price_is_stale`); `apply_settle` differs by one call (`bet_event_instance`). Nothing
  else was dropped (diffed line by line), so the outbox, the closing and the ledger posting stay as they were.
- `demo_match_minute` equals `clockAt` + `matchMinute` of `demo-clock.ts` for every phase (45 at half-time, `since/300`
  match seconds, 990000 ms start of the second half). The SQL returns -1 from the whistle while the TS minute stays 90
  for the two minutes of "full time": a price taken at 90' and decided after the whistle is refused as stale. Safe side.
- Grants: `ALTER DEFAULT PRIVILEGES … GRANT SELECT… TO gannar_app` (900) and `EXECUTE TO PUBLIC` (2000) cover the new
  table and functions; the test reads them as `gannar_app`. `prefixture_bets` has no INSERT/UPDATE/DELETE for the app.
- The new `bets`-typed function parameter ties `bet_event_instance` to the `bets` row type; a later `ALTER TABLE bets`
  is fine, a `DROP COLUMN` of a used column is not a concern here.
- A bet open at the upgrade keeps its settlement basis in TS and in SQL (`prefixtureInstanceOf` ==
  `prefixture_event_instance`, parity by formula; legacy bets are tried first in `demo.controller.ts:88`).

## Findings

### M1. A failed migration leaves the three old API replicas stopped (Medium, availability)

`infra/prod/bosgame/deploy.sh:83` stops `api-1 api-2 api-3` before `up -d --wait` (the T67 N1 fix, correct for the
money). If `migrate` then fails (it rolls back whole, single transaction) `set -e` ends the script with the API down
and the site answering 503 until someone runs `compose start api-1 api-2 api-3`, which brings the *old* containers
back on the untouched old schema. Suggestion: an `ERR` trap armed right after the `stop` and disarmed once `migrate`
has exited 0, doing that `start`. Not applied: it is a deploy-script change and not a money rule; say if you want it.

### M2. A price taken on a live match is refused after 5 seconds, including time spent queued (Medium, load test)

`4100:56-65` (`demo_price_is_stale`) and `wallet_reserve_core`: `pricedAt` is stamped in the API
(`demo-price-guard.ts:62`), the decision uses `clock_timestamp()`. With the load-shed queue raised from 100 to 300
(`app-config.ts:10`) a request can wait longer than 5 s for a pool connection under saturation and then be answered
`ODDS_CHANGED` instead of being decided. It is the safe direction (a refusal, never an acceptance at an old price) and
only for in-play matches, but a k6 run against live fixtures will show rejections that are not risk decisions, and
they land in `decisions` and in the operations view as such. Keep it in mind when reading T61 results; filter by reason.

### M3. The operations view costs five aggregate queries per open tab every 5 s (Medium, performance)

`operations.repository.ts` scans the last 300 s of `decisions` four times with `percentile_cont` plus one `ORDER BY`,
no cache, polled each `POLL_MS = 5_000` (`use-backoffice.ts:145`). Under 2000 req/s that is up to 600k rows per scan
on the same Postgres as the money path (own pool, max 5, so it cannot starve the wallet pool, but it competes for CPU
on a 2-CPU database container). Suggestion: one query with `FILTER`/`percentile_cont` array form and a 2 s
in-process cache. Read-only and role-limited, so not a correctness issue.

### M4. The web e2e and the review traffic now pay one extra API call per bet (Medium/Low, performance)

`handleBet` (`handlers.ts:551`, `findAttempt` at 430) lists the player's last 20 bets before every new bet to
make the retry idempotent (T69). It is correct (a retry finds its bet, then `debit` replays) but is a second
round trip on the hot path of the browser flow; the provider API is not affected. A cheaper variant: look up by
`reserveId` (`GET /v1/demo/players/:p/bets/:reserveId` exists for settle) instead of listing 20.

### L1. Retry window of 20 bets (Low)

A retry with the same key after the player has placed more than 20 other bets finds nothing, the reserve replays
(same payload) or answers 409 (other price) and `findAttempt` cannot find the bet: the 409 reaches the user. No
second charge (the wallet key is unique); it is a rare dead end. Same fix as M4.

### L2. Body is read before the session is checked (Low)

`handlers.ts:140,543,582` call `readLimitedJson` before `authenticate`. Bounded to 64 KiB by the edge and by the
reader, so it is only a little work for an anonymous request.

### I1. Things verified and fine

- **Duplicated charge:** BFF key → `reserveId = W-HMAC(player,key)`; concurrent same-key sends serialize on the
  `(operation, reserve_id)` claim, the loser sees a replay or a 409 and reports the existing bet; `debit` retries once
  and the API replays the same debit. A refused settle is now kept with `INSERT … ON CONFLICT DO NOTHING` in its own
  statement after the rollback: it touches no money and no `operations` row, so a corrected settle is still applied
  (and `claim_operation` ignores `REFUSED_RESULT` for the 202 replay check).
- **Login limiter (`admit`):** the slot is taken with an atomic `RETURNING count` before the password is verified; the
  worst case of a crash in between is a counted failure (stricter, never looser).
- **Rate-limit/edge:** `/v1/backoffice*` answers 404 only on the player host; the console reaches the API through
  `API_BASE_URL=http://proxy:8081` (`handle /v1/*`), which is untouched. The 64 KiB body cap is far above the largest
  reserve (50 selections).
- **K = 8:** the live rule set is already v2 with K = 8 (`self-check.md` F1), so the shard script in the deploy is a
  no-op; the demo reset keeps K and the higher event cap (`baseline-rules.ts`).
- **First start of the new version:** no new required environment variable (`git diff` of `app-config.ts` is one
  default); `migrate` is a `service_completed_successfully` dependency of every API replica; the API only reads
  `prefixture_bets` after that.

## Coverage and limits

Confidence is high for the SQL (all of it applies on a database with open bets, USD wallets and the demo
accounts, and money is unchanged), medium for `handlers.ts` (read, not run against a live API here), low for
`match-generator.ts` and `fixtures.ts` (470 + 366 changed lines of price generation: only their callers and the
clock/instance parity were read; their own tests are the evidence). Not covered: the live `pgmigrations` table of
the host, the simulator, the web screens, the diagrams.
