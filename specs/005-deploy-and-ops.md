# 005 - Deployment, resilience and observability

**Status:** Approved (supervisor decision) · **Date:** 2026-12-17 · **Tasks:** T01, T09, T11, T12, T13, T28 and supervisor deploy

## Goal
Public HTTPS URL that keeps answering while reviewers send traffic and restart the service. Enough logs to explain any rejection and where the time goes.

## Topology (BOSGAME E5, owner decision 2026-12-17)
```
Internet -> Cloudflare (TLS, WAF off for the review host) -> cloudflared x2 -> Caddy (LB, health checks, retry)
  -> api x3 (NestJS on Fastify)      -> PostgreSQL 17 (single node, WAL on, backups)
  -> web x2 (Next.js)
```
- docker compose, restart policies, resource limits, Postgres tuned (`max_connections`, `shared_buffers`, `synchronous_commit=on`).
- Caddy drops a failed API instance after one failed health check and retries idempotent calls on another instance (safe because every operation is idempotent).
- Reuse patterns from `another-project\infra\prod\docker-compose.tunnel.yml`, `infra/prod/caddy/Caddyfile.tunnel`, `scripts\deploy-bosgame.ps1`, `infra/prod/bosgame/deploy.sh`.
- **Isolation on BOSGAME:** its own compose project name (`gannar-challenge`), its own networks and volumes (label `gannar=1`), its own Cloudflare tunnel and hostname. Never touch the other stacks on that server (otherproject, jellyfin, media-services, their caddy, the `otherhost` tunnel) nor their containers, networks or volumes.
- **Database roles (D124):** migrations run as the owner; the API connects as `gannar_api` (DML and EXECUTE only: no DDL, no TRUNCATE, no ownership), provisioned by the migrate step from `APP_DB_PASSWORD`.
- **Back-office role (T66, D144):** the operator routes, rule publishing and level overrides use a second pool and the login `gannar_bo` (member of `gannar_backoffice`), provisioned from `BACKOFFICE_DB_PASSWORD` (generated into `.env` by `deploy.sh`, never committed; `BACKOFFICE_DATABASE_URL` is required in production). It reads, and writes only rules, overrides and operator data: no write on wallets, ledger, bets or operations, no EXECUTE on the money functions.
- **Cloudflare:** no WAF managed rules, Bot Fight Mode or rate limiting on the API and app hostnames for the review window, so review traffic is not challenged or throttled; caching off for `/v1/*`.
- **Latency reporting:** the README reports p99 measured locally (on BOSGAME, no network) and p99 measured through the public URL, and explains the gap (Argentina <-> Cloudflare edge <-> reviewer).
- Single Postgres is the known single point of failure; the AWS design (diagram 2) uses Multi-AZ RDS. Documented in the README.

## Observability
- Structured JSON log per decision (`conventions/06`), correlation id from `X-Request-Id`.
- `/metrics` (Prometheus text): counters per operation/outcome, histograms per stage (`parse`, `risk`, `db_lock`, `db_commit`, `total`), pool in-use/waiting, in-flight, rule-set version.
- `/health` (process up), `/ready` (DB reachable and migrations current). Graceful shutdown drains in-flight requests on SIGTERM (compose `stop_grace_period`).

## Load and chaos plan
| Scenario | Proves |
|---|---|
| 1,000 req/s mixed reserve/debit for 5 min | p99 < 300 ms |
| Same-player burst (50 concurrent, one player) | balance >= 0, exposure within cap |
| Retry storm (every request sent 3x, some after response) | no duplicate money movement |
| 20,000 settles in 60 s, 30% before debit | durable, exactly-once, reconciliation clean |
| Kill one API replica at 30 s, restart at 60 s | error budget < 0.5%, no money anomaly |
| Restart the whole stack mid-run | nothing lost, retries resolve to stored responses |
Every run saved under `docs/test-evidence/` with the reconciliation result.

## Acceptance criteria
- **CA-1:** `docker compose up` brings the full stack to ready and a smoke script passes - `scripts/smoke.ts`
- **CA-2:** Killing any single API replica under load keeps the success rate above 99.5% and reconciliation clean - `loadtest/chaos/chaos-load.ts` (kill-replica scenario)
- **CA-3:** A full-stack restart under load loses and duplicates nothing - `loadtest/chaos/chaos-load.ts` (restart-stack scenario)
- **CA-4:** Given a `reserveId`, the log line and the decisions row explain the rejection and show per-stage timings - `apps/api/test/observability/explain.test.ts`
- **CA-5:** `/metrics` exposes the stage histograms and the pool gauges - `apps/api/test/observability/metrics.test.ts`
- **CA-6:** SIGTERM finishes in-flight requests before exit - `apps/api/test/http/graceful-shutdown.test.ts`
- **CA-7:** The deployed URL answers over HTTPS for front, back office and API from outside the LAN (supervisor checks with the owner's OK)
- **CA-8** (autonomous decision, see D185): an API replica listens, so answers `/ready`, only after it opened its whole connection pool and ran a rolled-back reserve on each connection; the warm-up writes nothing and idle connections stay open - `apps/api/test/http/warm-up.test.ts`
