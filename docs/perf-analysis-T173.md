# T173: why 1,000 req/s does not pass every time

Analysis only from files and source; no load test was run for it. "Hypothesis" means not proven.

## What the failed run shows

`docs/test-evidence/20261221T0222-T16-reserve-1000rps-summary.json` (first of the three T172 runs):
156 server errors, 878 dropped iterations, reserve p99 826 ms (p50 10.4 ms, p95 72.5 ms), 983 VUs
at the peak, reconciliation clean. Runs 2 and 3: p99 54-57 ms.

- The summary has no timeline, so it does **not** say whether the errors were at the start.
- All three runs started from a fresh stack (`down -v`, `up -d --build --wait`), so each one had
  cold API replicas. Cold replicas alone therefore do not explain why only run 1 failed. What set
  run 1 apart was most likely the image build just before it (runs 2 and 3 reused the layers).

## Ranked hypotheses

| # | Hypothesis | Evidence that would confirm it | Money risk of the fix | Action |
|---|---|---|---|---|
| H1 | Cold connections: `pg-pool` closes a connection after 10 s idle (its default), so after a start, a lull or the k6 setup the pool is mostly closed. The first traffic opens up to 20 connections per replica at once, and each new PostgreSQL backend loads its catalog cache and compiles the PL/pgSQL of `wallet_reserve` on first use. | Timeline: errors or p99 spike in the first seconds; `gannar_db_pool_connections{state="total"}` rising at the start | None: connection lifetime and a rolled-back dry run | Done |
| H2 | Host after the image build: the Docker VM is still writing build layers and evicting cache; API, PostgreSQL and k6 share its CPU (D167 measured CPU pressure of 12-50% in slow seconds). | Run 1 fails right after `build`, passes when the same stack starts some minutes after the build; disk and PSI samples (`loadtest/stalls.ts`) | Not a service change | Measure |
| H3 | Cold JavaScript: V8 has not optimised the request path, zod builds its parser on first use. | CPU of the API replicas high in the first seconds with an already open pool | None: pure functions only | Done (cheap, effect expected to be small) |
| H4 | Upstream connection reuse: Caddy keeps idle upstream connections for 2 min, Fastify closes them after 72 s, so Caddy can reuse a connection the API is closing (502 where the route is not retried). Caddy also keeps only 32 idle connections per upstream, so after a burst it closes and reopens many. | `connection reset` in the Caddy log | None | Done (config) |
| H5 | Per-request logging in production (`LOG_LEVEL=info`): two lines per request, and pino-http binds the whole request, headers included, to every line of the request, so the decision line carries them too. | Size of one decision line | None: log shape | Done. It cannot change the k6 result: the local stack runs at `warn` |
| H6 | Empty, never-analysed tables: a cached plan made at start can stay poor until the first autoanalyze (up to 60 s). | `pg_stat_statements` / `auto_explain` in the first minute | Schema or `ANALYZE` job | Proposal |
| H7 | Checkpoint or WAL stalls (D183, T155 not run). | `pg_stat_checkpointer` against the slow seconds | Config only | Proposal |

Checked and left alone: PostgreSQL JIT (cost threshold 100,000; these statements are far below),
`track_io_timing` (already on in the local stack), `bodyLimit`, `trustProxy`, the shed threshold,
pool size, replica count and `shared_buffers` (D177), `synchronous_commit` and `fsync`.

## Readiness

`/ready` is a `SELECT 1` and `/health` answers as soon as the process listens. So an instance counted
as ready while every connection was still to be opened. The warm-up now runs before `listen`.

## What the warm-up does and does not do

Per replica, before listening: opens every pool connection (all but the `LISTEN` one already open),
and on each one reads no rows from the hot tables (`LIMIT 0`, loads relation and index metadata) and
runs `wallet_reserve` for an unknown player inside `BEGIN ... ROLLBACK`. Nothing is committed; no
wallet row exists to lock. Idle connections are now kept open.

Not warmed: the statements of the accepted path (hold, liability, ledger triggers), which need a
wallet and would mean writing and undoing money rows; debit, settle and cancel; connections reopened
after a database restart.

## Proposals, not done

1. `fillfactor` below 100 and tighter autovacuum on `wallets`, `event_liability`, `player_risk`
   (updated on every bet): needs a migration, excluded from this task.
2. `ANALYZE` or autovacuum thresholds for `decisions`, `bets`, `ledger` on a new database (H6).
3. Covering indexes on the reserve path: migration; no evidence they are the limit.
4. Log rotation in `infra/prod/docker-compose.yml` (`max-size`, `max-file`): the default driver
   grows without limit. Disk safety more than speed; it decides how long logs are kept, so it is the
   owner's call.
5. Asynchronous pino destination: less blocking, but a crash loses the last lines. Not proposed
   while logs are the way to explain a rejection.

## Skills looked at

Used: `fastify-best-practices`, `nestjs-best-practices`, `supabase-postgres-best-practices`,
`k6-load-testing` (its rule against load without authorisation: none was run). A `find-skills`
style web search found generic Node profiling skills on skills.sh (`performance-profiler`,
`nodejs-performance`, `lanterna-profiler`) and none for pool warm-up. None was installed.
