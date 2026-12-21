# Implementation plan

Tasks in priority order **within each lane**. Lane tags: **[A]** backend loop (`.worktrees/loop-a`, branch `loop-a/<phase>`), **[B]** front loop (`.worktrees/loop-b`, branch `loop-b/<phase>`), **[S]** supervisor session (repo root, `main`; the only one that commits on `main`). A loop takes the first unchecked task of its lane whose dependencies are checked (PROMPT.md).

Every task lists: description, criteria (CA of a spec), verification (always through `node scripts/evidence.ts <task> <name> -- <command>`, so the run is saved in `docs/test-evidence/`), dependencies, folders, size (S = 1-2 files, M = 3-5, L = 5-8+). Tick `[x]` only after verifying, in the same commit as the code and the evidence file. **TDD is mandatory** (`conventions/13-tdd.md`): each CA needs a saved `-red-FAIL` run before its green run; the supervisor rejects merges without it.

Integration tests use the dev PostgreSQL from `infra/dev/docker-compose.yml` (host port 5440, reached from the toolchain container as `host.docker.internal:5440`), one database per test file.

## Model per task (set by the supervisor, conventions/12)

Session models: **lane A = opus**, **lane B = sonnet** (each worktree's `.claude/settings.local.json`). A task whose model differs from its lane's session model is delegated by the loop to one subagent with that model.

| Model | Lane A | Lane B | Why |
|---|---|---|---|
| **opus** | T03, T04, T05, T06, T07, T09, T10, T11, T12, T15, T18 | T29 | A bug here is disqualifying (money, idempotency, concurrency, durability, risk rules, auth) or the reasoning carries the points (tuning, AWS design and cost) |
| **sonnet** | T01, T02, T08, T13, T14, T16, T17, T19 | T20, T21, T22, T23, T24, T25, T26, T27, T28 | Well-specified implementation with strong tests around it |
| **haiku** | - | T20a | Mechanical follow-ups the supervisor adds |

## Architecture (decided, see docs/decisions.md)

| Piece | Choice | Decision |
|---|---|---|
| Monorepo | pnpm workspaces: `apps/api`, `apps/web`, `apps/simulator`, `packages/contracts`, `packages/ui`, `packages/i18n`, `loadtest/`, `infra/` | D006 |
| API | NestJS 11 on Fastify, zod pipe, `pg`, PL/pgSQL for the money-critical part, nestjs-pino, prom-client | D006, D007 |
| Web | Next.js 16 + React 19, Tailwind v4 + GANNAR tokens, shadcn/Radix, lucide-react, TanStack Query, Zustand, next-intl, BFF route handlers, SSE | D006, D009 |
| Money | wallet row lock + append-only ledger + unique operation keys + CHECK constraints; implicit debit on early settle; durable inbox | D007, D008 |
| Risk | hard limits in SQL under lock, scoring in TS, levels with multipliers, runtime rule sets with audit | spec 002, D010 |
| Deploy | BOSGAME, 3 API + 2 web replicas, Caddy, 2 cloudflared, Postgres 17 | D004 |
| Language | TypeScript everywhere; repo in English; UI en/es/pt | D001, conventions/11 |

---

## Phase 0 - Foundations

### - [x] T00 [S]: Specs, frozen contract and two-lane plan
Specs 002-005, `contracts/openapi.yaml`, threat model, design tokens and `design/gannar/`, decisions D004-D012, conventions 10-11, this plan.
**Verification:** `node scripts/evidence.ts T00 openapi-lint -- scripts\pnpm.cmd dlx @redocly/cli@2 lint contracts/openapi.yaml`

### - [x] T01 [A]: Monorepo scaffold, API skeleton and dev infrastructure
Root `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json` (strict flags of conventions/02), `eslint.config.ts` (`--max-warnings 0`), Prettier, Vitest workspace. `apps/api`: NestJS on Fastify, `nestjs-pino`, config module (env validated with zod), `/health`, `/ready`. `infra/dev/docker-compose.yml`: PostgreSQL 17 on host port 5440 (label `gannar=1`). `apps/api/Dockerfile` (multi-stage, Node 24 slim pinned by digest).
**Criteria:** `install`, `typecheck`, `lint`, `test` green; `/health` and `/ready` tested with `app.inject()`; no `.js` source files.
**Verification:** `node scripts/evidence.ts T01 scaffold -- "scripts\pnpm.cmd install --frozen-lockfile && scripts\pnpm.cmd -r --if-present typecheck && scripts\pnpm.cmd -r --if-present lint && scripts\pnpm.cmd -r --if-present test"` (pnpm treats `lint test` after `typecheck` as arguments of the first script, so the three runs are chained)
**Dep.:** T00 · **Folders:** root configs, `apps/api`, `infra/dev` · **Size:** L

### - [x] T02 [A]: `packages/contracts` (zod schemas of the contract)
zod schemas and inferred types for every schema and request/response of `contracts/openapi.yaml`, money/odds helpers (decimal string <-> integer minor units, no floats), reason/signal/error code enums. A test checks enum parity and validates every example of the OpenAPI file.
**Criteria:** parity test green; money helpers property-tested (round trip, no float path).
**Verification:** `node scripts/evidence.ts T02 contracts -- scripts\pnpm.cmd --filter contracts test`
**Dep.:** T01 · **Folders:** `packages/contracts` · **Size:** M

### - [x] T03 [A]: Database schema, migrations and constraints
`node-pg-migrate` SQL migrations: `players`, `wallets` (balance, held, CHECKs), `ledger` (append-only, trigger blocks UPDATE/DELETE), `bets` (state), `operations` (unique `(operation, reserve_id)`, payload hash, stored response), `decisions`, `inbox_events`, `tombstones`, `dead_letters`, `player_risk`, `player_level_history`, `rule_sets`, `rule_audit`, `event_liability` (event_id, shard), `operators`, `sessions`. Seed rule set v1 (spec 002 defaults) and two operators (viewer, operator) with argon2 hashes from env.
**Criteria:** constraint tests: negative balance impossible, held > balance impossible, duplicate operation key impossible, ledger immutable.
**Verification:** `node scripts/evidence.ts T03 schema -- scripts\pnpm.cmd --filter api test test/db`
**Dep.:** T01 · **Folders:** `apps/api/db`, `apps/api/test/db` · **Size:** L

## Phase 1 - Money core (25 points + disqualifying conditions)

### - [x] T04 [A]: reserve
`wallet_reserve` PL/pgSQL (idempotent insert, wallet `FOR UPDATE`, hard limits against stored level, event-liability shards, HOLD ledger row, bet, decision) + `POST /v1/wallet/reserve` (provider-key guard with constant-time compare, zod pipe, pure checks: payout mismatch, odds range, selection count, duplicates). Decision row with limit checks and stage timings.
**Criteria:** spec 003 CA-1, CA-12; spec 002 CA-1, CA-7.
**Verification:** `node scripts/evidence.ts T04 reserve -- scripts\pnpm.cmd --filter api test test/wallet test/risk/hard-limits test/http`
**Dep.:** T02, T03 · **Folders:** `apps/api/src/wallet`, `apps/api/db`, `apps/api/test` · **Size:** L

### - [x] T04a [A]: `contracts` loadable by the compiled API (supervisor follow-up of T04)
The compiled API cannot load `packages/contracts` at runtime (extensionless TS source, devDependency only, absent from the `--prod` image). Give `contracts` a build output (`dist` with `exports`), make it a `dependency` of `apps/api`, build and copy it in the API Dockerfile.
**Criteria:** the production image starts and `POST /v1/wallet/reserve` answers through the compiled code.
**Verification:** `node scripts/evidence.ts T04a image -- <command that builds the API image, runs it against the dev Postgres and calls /ready and one reserve>` (red run first: the same command against the current image)
**Dep.:** T04 · **Folders:** `packages/contracts`, `apps/api`, root configs · **Size:** S

### - [x] T05 [A]: debit, settle, cancel, state machine, out-of-order, expiry
PL/pgSQL functions + endpoints. Implicit debit on settle-before-debit; late debit returns `ALREADY_APPLIED`. Unknown bet: park in `inbox_events` (202) and drain when the reserve is accepted. Cancel before reserve: tombstone. `PAYOUT_EXCEEDS_POTENTIAL` 422. Expiry job with `FOR UPDATE SKIP LOCKED`.
**Criteria:** spec 003 CA-6, CA-7, CA-7b (parked event + rejected reserve never pays), CA-9, CA-10.
**Verification:** `node scripts/evidence.ts T05 operations -- scripts\pnpm.cmd --filter api test test/wallet test/out-of-order`
**Dep.:** T04 · **Folders:** `apps/api/src/wallet`, `apps/api/db`, `apps/api/test` · **Size:** L

### - [x] T06 [A]: Idempotency and replay
Canonical payload hash; stored responses returned with `idempotentReplay: true`; `409 IDEMPOTENCY_CONFLICT` on mismatch; 100 concurrent identical reserves; replay of every operation after an API restart (new Nest app on the same DB).
**Criteria:** spec 003 CA-3, CA-4, CA-5.
**Verification:** `node scripts/evidence.ts T06 idempotency -- scripts\pnpm.cmd --filter api test test/idempotency`
**Dep.:** T05 · **Folders:** `apps/api/src/wallet`, `apps/api/test/idempotency` · **Size:** M

### - [x] T07 [A]: Reconciliation
SQL invariant check (`balance = opening + sum(balance_delta)`, `held = sum(held_delta)`, no negatives, no exposure above cap) as a service, a test helper called at the end of every money test, and `GET /v1/backoffice/reconciliation` (auth added in T12).
**Criteria:** spec 003 CA-11. [x]
**Verification:** `node scripts/evidence.ts T07 reconciliation -- scripts\pnpm.cmd --filter api test test/wallet/reconciliation`
**Dep.:** T05 · **Folders:** `apps/api/src/reconciliation`, `apps/api/test` · **Size:** M

### - [x] T08 [A]: Demo endpoints
Seeded match generator (teams, markets, odds with a margin, live markets), `POST /v1/demo/matches/{id}/results`, demo players create/list/wallet (idempotent creation). Unblocks lane B's front and simulator.
**Criteria:** same seed gives the same match; odds always valid per the contract; player creation idempotent; market and selection keys are exactly the ones fixed in D902 (the front translates them); `POST /v1/demo/matches/{id}/results` returns one outcome per selection of every market, with `market`, `selectionId` and `isWinning` (the front settles from it, D904).
**Verification:** `node scripts/evidence.ts T08 demo -- scripts\pnpm.cmd --filter api test test/demo`
**Dep.:** T04 · **Folders:** `apps/api/src/demo`, `apps/api/test/demo` · **Size:** M

## Phase 2 - Risk engine (20 points)

### - [x] T09 [A]: Runtime rule sets
Versioned immutable rule sets, zod validation (ranges, `LOW >= MEDIUM >= HIGH` multipliers, ordered thresholds), publish with `baseVersion` (409 if stale), audit with diff, in-memory cache refreshed by `LISTEN/NOTIFY` + 5 s poll, version stored in each decision.
**Criteria:** spec 002 CA-6.
**Verification:** `node scripts/evidence.ts T09 rules -- scripts\pnpm.cmd --filter api test test/rules`
**Dep.:** T04 · **Folders:** `apps/api/src/rules`, `apps/api/test/rules` · **Size:** M

### - [x] T09a [A]: Stable database tests (supervisor follow-up)
The full suite on main fails about 1 run in 3 with `HookTimeoutError` in database setup hooks (`docs/test-evidence/20261218T0808-T09-merged-main-rerun-FAIL.txt`, `20261218T0811-...-FAIL.txt`), while the run in between passes. The toolchain container reaches the dev Postgres through `host.docker.internal` (Windows port forwarding), which stalls under load. Connect the toolchain container to the dev compose network and reach Postgres by service name (`scripts/pnpm.cmd` joins the network when it exists; the database URL in tests follows); keep a fallback to `host.docker.internal`. Then size workers and hook timeouts from measurement, and make leftover `gannar_t_*` databases impossible to accumulate (drop stale ones at suite start).
**Criteria:** five consecutive full runs green; no `gannar_t_*` database left after a run.
**Verification:** `node scripts/evidence.ts T09a stable -- <command that runs the full workspace test 5 times and fails on the first failure>` (red: the existing FAIL files above)
**Dep.:** T09 · **Folders:** `scripts/pnpm.cmd`, `apps/api/test`, `infra/dev`, root configs · **Size:** S

### - [x] T10 [A]: Signals, score, levels, override
Rolling counters on `player_risk` updated on reserve/settle, the seven signals of spec 002, score, levels, immediate escalation, 15 min de-escalation cool-down, operator override (audited), level history.
**Criteria:** spec 002 CA-4, CA-5, CA-8.
**Verification:** `node scripts/evidence.ts T10 risk -- scripts\pnpm.cmd --filter api test test/risk test/rules/override`
**Dep.:** T09 · **Folders:** `apps/api/src/risk`, `apps/api/test/risk` · **Size:** L

### - [x] T11 [A]: Concurrency suite
200 concurrent reserves of one player; concurrent bets on one event against the liability cap; retry storm (each request 3x, some after the response). Reconciliation after each.
**Criteria:** spec 002 CA-2, CA-3, CA-3b (cap never exceeded by even 1 cent, no deadlocks); spec 003 CA-2.
**Verification:** `node scripts/evidence.ts T11 concurrency -- scripts\pnpm.cmd --filter api test test/concurrency`
**Dep.:** T06, T07, T10 · **Folders:** `apps/api/test/concurrency` · **Size:** M

## Phase 3 - Back office API and apps

### - [x] T12 [A]: Back office API
Operator login (argon2, rate limited), `__Host-bo_session` cookie (HttpOnly, Secure, SameSite=Strict), roles viewer/operator (deny by default), players list/detail, decisions list/detail, rules active/publish/history/version, level override, overview, SSE stream, reconciliation, dead letters.
**Criteria:** [x] every endpoint of the `backoffice` tag tested, including 401/403 paths; [x] spec 004 CA-6 (API side); [x] demo accounts `operator`/`operator-demo` and `viewer`/`viewer-demo` seeded for the reviewer login (D903).
**Verification:** `node scripts/evidence.ts T12 backoffice-api -- scripts\pnpm.cmd --filter api test test/backoffice`
**Dep.:** T09, T10 · **Folders:** `apps/api/src/backoffice`, `apps/api/test/backoffice` · **Size:** L

### - [x] T20 [B]: Diagram 1 - components, bet journey, failures
`docs/diagrams/01-system.md` with Mermaid: component diagram, sequence of a bet (reserve -> debit -> settle, including retries and settle-before-debit), and a failure table/diagram (instance dies, DB restart, retry storm, crash mid-batch). Rendered PNG/SVG next to it.
**Criteria:** [x] matches specs 003 and 005; [x] renders on GitHub (8 Mermaid blocks, all rendered by mermaid-cli without errors).
**Verification:** `node scripts/evidence.ts T20 diagram1 -- scripts\pnpm.cmd dlx @mermaid-js/mermaid-cli -p docs/diagrams/puppeteer-config.json -i docs/diagrams/01-system.md -o docs/diagrams/01-system.svg` (`-p` added, see D900)
**Dep.:** T00 · **Folders:** `docs/diagrams` · **Size:** M

### - [x] T20a [B]: Diagram 1 follow-up (supervisor review)
In `docs/diagrams/01-system.md` section 2.1 align with spec 003 / contract: the late debit answers `200 outcome ALREADY_APPLIED` (not "status already_debited"); cancel before reserve answers `202 PARKED` (not 200). Re-render the SVGs.
**Verification:** `node scripts/evidence.ts T20a diagram1 -- scripts\pnpm.cmd dlx @mermaid-js/mermaid-cli -p docs/diagrams/puppeteer-config.json -i docs/diagrams/01-system.md -o docs/diagrams/01-system.svg`
**Dep.:** T20 · **Folders:** `docs/diagrams` · **Size:** S · **Model:** haiku

### - [x] T21 [B]: `packages/ui` - tokens and shadcn components
Tailwind v4 importing `design/gannar/tokens.css` mapped to shadcn variables; shadcn init (Radix); components: Button (primary/secondary/success/outline/ghost with hover rim), Card, Badge, Pill, Input, Select, Dialog, Tabs, Table (pill rows), Toast (Sonner), RiskLevelBadge (text + lucide icon + color), Header with the demo banner, Sidebar, MobileNav, LiveDot. Montserrat via `next/font/local`.
**Criteria:** spec 004 CA-10 (no raw colors outside tokens, tested); components render in a test.
**Verification:** `node scripts/evidence.ts T21 ui -- scripts\pnpm.cmd --filter ui test`
**Dep.:** T01 · **Folders:** `packages/ui` · **Size:** L

### - [x] T22 [B]: `packages/i18n` - en, es, pt
next-intl message files for all UI text, including every reason code, signal code, error code, risk level and market key of the contract; key-parity test across the three locales; ICU plurals; formatting helpers for money/odds/dates with `Intl`.
**Criteria:** spec 004 CA-1 (keys part).
**Verification:** `node scripts/evidence.ts T22 i18n -- scripts\pnpm.cmd --filter i18n test`
**Dep.:** T01, T02 · **Folders:** `packages/i18n` · **Size:** M

### - [x] T23 [B]: `apps/web` shell
Next.js 16 App Router, layout (header, sidebar, mobile nav, demo banner), locale switcher (cookie), TanStack Query provider, Zustand stores folder, server-only API client typed from `packages/contracts`, BFF route handlers (provider key and operator session stay on the server), security headers and CSP without `unsafe-inline` scripts, operator login page, `/backoffice` route guard. A test fails on JSX string literals (spec 004 CA-1).
**Criteria:** typecheck, lint, unit tests green; no literal UI strings.
**Verification:** `node scripts/evidence.ts T23 web-shell -- scripts\pnpm.cmd --filter web --filter ui --filter i18n typecheck lint test`
**Dep.:** T21, T22 · **Folders:** `apps/web` · **Size:** L

### - [x] T24 [B]: Player front
Match and odds (`/v1/demo/match` via BFF, new match on reload), bet slip in Zustand (up to 3 selections, stake, potential payout computed with the contract money helpers), player picker, place bet = BFF calls reserve then debit, rejection shows the localized reason and the unchanged balance, "Finish match" settles open bets through the BFF, balance via React Query with invalidation after each mutation.
**Criteria:** spec 004 CA-2, CA-3 (component tests now; e2e in T28).
**Verification:** `node scripts/evidence.ts T24 player-front -- scripts\pnpm.cmd --filter web test`
**Dep.:** T23 (real API: T05, T08) · **Folders:** `apps/web/app/(play)`, `apps/web/features/betting` · **Size:** L

### - [x] T25 [B]: Simulator
`apps/simulator` (TypeScript, `tsx`, `undici`): seeded RNG, player profiles (casual, high_roller, sharp, bot, prober, chaser), rate and duration, duplicate sends / resend after 2 s / resend after response, settle before debit, match-end mode (20,000 results in 60 s), summary (requests, accepted, rejected by reason, replays, p50/p95/p99) and final reconciliation call. Exposed both as CLI and as a library.
**Criteria:** spec 004 CA-7, CA-8.
**Verification:** `node scripts/evidence.ts T25 simulator -- scripts\pnpm.cmd --filter simulator test`
**Dep.:** T02 (real API: T05, T08) · **Folders:** `apps/simulator` · **Size:** L

### - [x] T26 [B]: Back office UI
Overview (SSE: rps, accept/reject, p99, players by level, reconciliation, dead letters), players table (risk yes/no, level badge, score, top signals, requests analysed, balance, exposure) and detail (signal breakdown value vs threshold, effective limits, level history, decisions), decisions table with filters and explanation drawer (limit checks, signals, rule-set version, stage timings), rules editor (form from the RuleSet schema, required reason, field errors, stale-version handling) and history with diffs, level override dialog. Viewer role sees no edit controls.
**Criteria:** [x] spec 004 CA-4, [x] CA-5, [x] CA-6 (component tests now; e2e in T28).
**Verification:** `node scripts/evidence.ts T26 backoffice-ui -- scripts\pnpm.cmd --filter web test`
**Dep.:** T23 (real API: T12) · **Folders:** `apps/web/app/backoffice`, `apps/web/features/backoffice` · **Size:** L

### - [x] T27 [B]: Simulator control in the back office
Operator starts a bounded simulation (profile mix, rate, duration capped) from the overview page; runs server-side through the simulator library; progress over SSE; stop button.
**Criteria:** cannot exceed the caps; only the operator role can start it.
**Verification:** `node scripts/evidence.ts T27 sim-control -- scripts\pnpm.cmd --filter web test`
**Dep.:** T25, T26 · **Folders:** `apps/web/features/simulation` · **Size:** M

### - [x] T27a [B]: Web production image (supervisor follow-up of T27)
`apps/web/Dockerfile` (Next.js standalone output, non-root user) that builds and copies the workspace packages the web app needs at runtime, including `apps/simulator` (D907). The simulator control must keep working in the image.
**Criteria:** `next build` passes with the simulator dependency; the image starts and serves `/` and `/api/simulation` (401 without session).
**Verification:** `node scripts/evidence.ts T27a web-image -- <command that builds the web image, runs it and checks / and /api/simulation>` (red run first: the same command before the Dockerfile exists)
**Dep.:** T27 · **Folders:** `apps/web` · **Size:** S

### - [x] T27b [B]: Integration fix after lane A T04a (contracts exports dist)
`apps/simulator` and `apps/web` Vitest configs load `contracts` from source with the `source` export condition (as `apps/api` and `i18n`, D104); `apps/web/Dockerfile` builds `contracts` before `next build`.
**Criteria:** simulator and web tests do not need `contracts/dist`; the web image builds and serves `/` 200 and `/api/simulation` 401.
**Verification:** `node scripts/evidence.ts T27b web-image -- node apps/web/scripts/check-image.ts` and the full workspace check. The red run (`*-T27b-sim-web-red-pass.txt`) did not reproduce in this worktree (simulator resolved `contracts` here), so the failing run is the main check `20261218T0210-T05-merged-main-FAIL.txt`.
**Dep.:** T27a · **Folders:** `apps/simulator`, `apps/web` · **Size:** S

### - [x] T24a [B]: Player front and simulator against the real API (supervisor follow-up)
T24 and T25 were tested with mocks only. Now that the wallet operations (T05) and demo endpoints (T08) are merged: an integration test that starts the API against a test database and drives the simulator's `createHttpTransport` (reserve, debit, settle, duplicates, out-of-order) and the web BFF calls of the player front, then checks the API's reconciliation is clean. Adjust the front if the real responses differ (draw_no_bet is gone, D108).
**Criteria:** [x] simulator run over HTTP ends with zero reconciliation mismatches; [x] player front BFF flow reserve -> debit -> finish match -> settle works against the real API; [x] repo test that every tracked text file is valid UTF-8 (`test/utf8-text-files.test.ts`).
**Verification:** `node scripts/evidence.ts T24a real-api -- <command that runs the integration tests>` (red first)
**Dep.:** T05, T08 · **Folders:** `apps/simulator`, `apps/web` · **Size:** M

### - [x] T28 [B]: Playwright end-to-end
Against the full local stack: place bet, rejected bet with unchanged balance, back office shows a risky simulated player with signals and requests analysed, rules edit changes the next decision and shows in history, viewer cannot edit, keyboard-only and axe checks. Fixed locale per test, waits for hydration; one run per locale for the smoke path.
**Client IP (from T12, D112):** the web BFF forwards the browser IP in `X-Forwarded-For` to the API, so the login rate limit is per client, not per web replica.
**Criteria:** [x] spec 004 CA-2 to CA-6, [x] CA-9; [x] client IP forwarded in `X-Forwarded-For` (unit test; the API side is T13).
**Verification:** `node scripts/evidence.ts T28 e2e -- scripts\pnpm.cmd --filter web e2e`
**Dep.:** T24, T26, T27 and lane A T12 merged into `loop-b` · **Folders:** `apps/web/e2e` · **Size:** M

## Phase 4 - Performance and resilience (15 points)

### - [x] T13 [A]: Observability and protection
`/metrics` (prom-client: counters per operation/outcome, histograms per stage, pool gauges, in-flight, rule-set version), one structured decision log line (conventions/06), `X-Request-Id`, load shedding (503 + Retry-After when the pool queue passes a threshold), body size limit, graceful shutdown on SIGTERM.
**Client IP (from T12, D112):** the API trusts `X-Forwarded-For` only from configured internal proxies (Caddy, the web BFF) and keys the login rate limit on the real client IP; tested with a spoofed header from an untrusted peer.
**Body limits (from T16, D910):** per-route body limits sized from the contract: `POST /v1/demo/players` must accept the contract maximum of 1,000 players (today 413 at the global 64 KiB); provider routes keep the tight limit.
**Reconciliation breaches (from T11, D113):** compare caps with max(stored total, open-bet total) so a real breach after lost updates is counted in exposureBreaches/capBreaches, not only as a MISMATCH; red with a corrupted counter.
**Criteria:** spec 005 CA-4, CA-5, CA-6.
**Verification:** `node scripts/evidence.ts T13 observability -- scripts\pnpm.cmd --filter api test test/observability test/http/graceful-shutdown`
**Dep.:** T05 · **Folders:** `apps/api/src/observability` · **Size:** M

### - [x] T14 [A]: Local multi-replica stack
`infra/dev/docker-compose.stack.yml`: Postgres 17 (tuned), 3 API replicas, Caddy load balancer with health checks and retries of idempotent calls, the web app when present. `scripts/smoke.ts` checks every replica and a reserve/debit/settle round trip.
**Criteria:** spec 005 CA-1.
**Verification:** `node scripts/evidence.ts T14 smoke -- node scripts/smoke.ts`
**Done (D115):** stack `gannar-stack`: Caddy on `127.0.0.1:8080`, API replicas direct on 3001-3003, Postgres on 5441; `TRUSTED_PROXIES` = the stack network (D112), `/metrics` answers 404 through Caddy (D114), pool 20 per API. The web profile (`--profile web`) does not build yet (lane B, see D115).
**Full-rate k6 run for lane B (T16):** `docker compose -f infra/dev/docker-compose.stack.yml up -d --build --wait`, then `$env:PROVIDER_KEY='gannar-stack-provider-key-dev-0001'; $env:OPERATOR_USER='operator'; $env:OPERATOR_PASSWORD='operator-demo'; node scripts/evidence.ts T16 k6 -- node loadtest/run.ts all` (API_URL defaults to `http://127.0.0.1:8080`). Stop with `docker compose -f infra/dev/docker-compose.stack.yml down -v`. Low-rate check on the stack saved as `*-T14-k6-low-rate-pass.txt`.
**Dep.:** T13 · **Folders:** `infra/dev`, `scripts/smoke.ts` · **Size:** M

### - [x] T15 [A]: Crash durability (20,000 results)
Start the stack, place N bets, fire 20,000 settles in 60 s (30% before debit), kill API containers mid-batch, restart, let the "provider" retry everything unanswered; assert reconciliation and exactly-once payouts.
**Criteria:** spec 003 CA-8.
**Verification:** `node scripts/evidence.ts T15 crash-mid-batch -- node loadtest/chaos/crash-mid-batch.ts`
**Done (D116):** 4,000 players, 20,000 bets; settles paced over 60 s with the late debits; all API replicas SIGKILLed at 25%, Postgres at 60%; the provider re-sends the unanswered calls and its 2 s checkpoint window with the same keys. Verdict: provider + wallet SQL + API reconciliation + two-sided. Red with `--naive` (`naive-settle.sql`). Harness tests: `loadtest/chaos/crash-mid-batch.test.ts` (Vitest `repo` project).
**Dep.:** T14 · **Folders:** `loadtest/chaos` · **Size:** M

### - [x] T16 [B]: k6 load suite (moved from lane A, D018)
k6 scripts in TypeScript, k6 image pinned by digest: `reserve-1000rps` (5 min, constant arrival rate, mixed reserve/debit), `same-player-burst`, `retry-storm`, `settle-storm` (20,000/min). Thresholds encode the guarantees (p99 < 300 ms, error rate). Summary JSON + a short `.md` per run in `docs/test-evidence/`, with reconciliation after each run.
**Criteria:** spec 003 CA-13 measured and saved. *Suite built and validated on one local API at low rate (D910); the full-rate run (1,000 req/s, 5 min; 20,000 settles/min) is rerun on the T14 stack with `node scripts/evidence.ts T16 k6 -- node loadtest/run.ts all` and its evidence saved then.*
**Verification:** `node scripts/evidence.ts T16 k6 -- node loadtest/run.ts all` (low rate: add `--scale 0.05 --duration 20s`)
**Dep.:** T14 · **Folders:** `loadtest/k6`, `loadtest/run.ts` · **Size:** M

### - [x] T16a [B]: settle-storm prepares one bet more than the rate promises (T18 finding)
At `--scale 0.05 --duration 30s` the settle scenario fired 501 arrivals (k6 starts one at t=0) but only 500 bets were prepared, so the last settle answered 404 (`http_req_failed`, no 5xx). Prepare now covers `floor(rate*seconds/60)+1` settles (`loadtest/k6/src/settle-plan.ts`, pure and unit-tested).
**Criteria:** [x] prepared bets >= the maximum settle iterations for every rate/duration; [x] count threshold unchanged.
**Verification:** `node scripts/evidence.ts T16a settle-plan -- scripts\pnpm.cmd --filter loadtest-k6 test` (red first)
**Dep.:** T16 · **Folders:** `loadtest/k6` · **Size:** S

### - [x] T15a [A]: 503, not 500, while the database is down (supervisor follow-up of T15)
During T15 some calls answered 500 while Postgres was down. Map connection errors (refused, terminated, timeout acquiring a client) to `503 SERVICE_UNAVAILABLE` with `Retry-After`, so providers retry instead of treating it as a bug; money state is unaffected either way.
**Criteria:** [x] with the database unreachable every provider operation answers 503 with Retry-After, never 500; tested without the stack (dev Postgres stopped or a bad URL).
**Verification:** `node scripts/evidence.ts T15a db-down -- scripts\pnpm.cmd --filter api test test/http` (red first)
**Dep.:** T15 · **Folders:** `apps/api` · **Size:** S

### - [x] T17 [A]: Chaos under load
`kill-replica` (kill one API replica at 30 s, restart at 60 s, during `reserve-1000rps`) and `restart-stack` (restart everything mid-run). Success rate, latency during the event, reconciliation.
**Criteria:** [x] spec 005 CA-2 (replica kills: > 99.5% success, measured 100%); [x] CA-3 (Postgres and whole-stack restart: nothing lost or duplicated).
**Done (D119):** `node loadtest/run.ts chaos [kill-replica|restart-stack|all] [--naive]` runs k6 `reserve-1000rps` plus a retrying witness provider; red first with `--naive` (106 duplicated payouts). The first real run exposed a load-balancer bug (retries of POSTs went out with an empty body): `request_buffers` fixed it, replica kills now cost 0 failed requests. Postgres restart: 18 s error window; whole stack: 26 s; no money anomaly.
**Verification:** `node scripts/evidence.ts T17 chaos -- node loadtest/run.ts chaos`
**Dep.:** T15, T16 · **Folders:** `loadtest/chaos` · **Size:** M

### - [x] T18 [A]: Tuning from measurements
Read the stage histograms of T16/T17; tune pool size, liability shards (K stays 1 unless the hot-event lock shows up in the histograms; if raised, re-run T11 CA-3 with the new K), indexes, PostgreSQL settings, Node settings; each change with before/after k6 evidence and a decision (D1xx).
**Hot wallet (from T16, D910):** 50 concurrent bets on one wallet give p50 180 ms / p99 ~1 s (serialized by the wallet lock). Measure the lock hold time of each money function, shorten it where possible without weakening the lock, and document the trade-off and numbers in the README.
**Criteria:** [x] p99 < 300 ms at 1,000 req/s with margin; [x] no money anomaly.
**Done (D118):** measured first (`loadtest/measure.ts`): the reserve tail was the expiry job (batch of 500 holding wallet and every event-liability row ~0.3-0.9 s), not K = 1, the pool, the Postgres config or the generator. Expiry batch 500 -> 25 with a drain loop: reserve p99 837 -> 62-81 ms in three full-rate runs, 503 sheds 12,638 -> 0, full k6 suite green at full rate, all reconciliations clean. K, pool size, Postgres durability settings and the shed threshold unchanged. Lock hold per money function and the hot-wallet trade-off in D118 and the README.
**Verification:** `node scripts/evidence.ts T18 tuned -- node loadtest/run.ts reserve-1000rps`
**Dep.:** T17 · **Folders:** `apps/api`, `infra` · **Size:** M

## Phase 5 - Deployment and deliverables (15 points + the rest)

### - [x] T19 [B]: Production compose for BOSGAME (moved from lane A, D018)
`infra/prod/docker-compose.yml` (3 API, 2 web, Caddy, 2 cloudflared, Postgres 17 with a volume and nightly `pg_dump`), `Caddyfile`, env example, `scripts/deploy-bosgame.ts` (archive by commit, scp, remote deploy script, health check). Reuse patterns from `another-project\infra\prod` (read only). No secrets in the repo.
**Criteria:** `docker compose config` valid; smoke script passes against it locally; Caddy routes `/api/simulation*` of a session to one web replica (sticky by cookie), because a simulator run lives in the replica that started it (D907); the web image is `apps/web/Dockerfile` from T27a; compose project name `gannar-challenge`, own networks/volumes/tunnel, nothing shared with the other stacks on BOSGAME (spec 005).
**Verification:** `node scripts/evidence.ts T19 prod-compose -- node scripts/smoke-prod.ts --compose infra/prod/docker-compose.yml`
**Dep.:** T14 · **Folders:** `infra/prod`, `scripts/deploy-bosgame.ts` · **Size:** M

### - [x] T29 [B]: Diagram 2 - AWS production architecture and monthly cost
Draw.io diagram with official AWS icons (skill `aws-architecture-diagram`): CloudFront + WAF, ALB, ECS Fargate (API and web, multi-AZ, autoscaling), RDS PostgreSQL Multi-AZ (+ RDS Proxy), ElastiCache only if justified, SQS for the inbox if justified, CloudWatch/X-Ray, Secrets Manager, ECR, Route 53. Justification per service and alternatives. `docs/aws-cost.md`: monthly cost at 1,000 req/s peak with assumptions (hours at peak, instance sizes, data transfer) from the public AWS price list.
**Criteria:** exported PNG/SVG committed; every service justified; cost table with assumptions.
**Verification:** `node scripts/evidence.ts T29 diagram2 -- node scripts/check-diagram-exports.ts docs/diagrams/02-aws-production` (a small TypeScript check, written in this task, that fails unless the `.drawio` source and its exported `.png` and `.svg` exist, are non-empty and the SVG has no error marker; red run `diagram2-red` first)
**Dep.:** T20 · **Folders:** `docs/diagrams`, `docs/aws-cost.md` · **Size:** M

### - [x] T40 [S]: Phase reviews (2026-12-19)
**Done:** phase reviews, the T67 review (`docs/review-T67-record.md`), the T68 review, `docs/diff-review-83900ef-main.md` and the final pass in `docs/security-review.md` (no High or Medium).
After phases 1, 2, 3 and 4: fresh-context `code-review` (standards + spec) and `security-review` on money/auth code; real findings become tasks for the owning lane.

### - [x] T40a [A]: Fixes from the T40 reviews, API side (supervisor)
From the fresh-context security and spec reviews (2026-12-18):
1. Long-odds accumulator answers 500 instead of REJECTED: `reserve-checks.ts:70` formats an expected payout above the money maximum (`money.ts:32` throws). Clamp or report it as a string; the bet must be REJECTED with a decision row. Boundary test (5 legs at odds 100, stake 500.00).
2. A dead-lettered parked event keeps its operations row (202) forever: a retry of a dead-lettered key must answer `409 INVALID_STATE` (D105); decide and document what a corrected payload gets. Tests for a retry after dead-letter (INVALID_EVENT and RESERVE_REJECTED).
3. Risk lag: `reportRiskEvent` swallows a failed update; retry or recompute, and correct the wording in spec 002 / D111 (a burst decided at the old level is bounded by the velocity cap; hard limits never depend on it).
4. With K > 1 a runtime decrease of `eventLiability` could exceed the new cap: refuse the decrease when K > 1, or check the shard sum.
5. Missing tests: level scaling inside SQL for maxPayout, eventLiability (floor(scaled/K)) and velocity at MEDIUM/HIGH; a multi-event bet with only one event at its cap; expiry raced against settle and cancel.
6. Security M1: the API connects as the Postgres superuser. Migrations run as owner, the API as a role with DML and EXECUTE only (prod and stack compose).
7. Security L2: the login rate limit lives in memory per replica; move it to Postgres so the replicas share it.
8. Security H2 (owner decision pending; default): in production the public demo operator can change global rules and overrides. Add a job that restores the baseline rule set and clears overrides every hour when `DEMO_RESET_INTERVAL` is set (prod sets it), audited and documented.
**Criteria:** each item red first, then green; reconciliation clean; full workspace check green.
**Verification:** `node scripts/evidence.ts T40a fixes -- scripts\pnpm.cmd --filter api test` plus the full check
**Dep.:** T17 · **Folders:** `apps/api`, `infra/dev`, `infra/prod` compose env only · **Size:** M

### - [x] T40b [B]: Fixes from the T40 security review, web side (supervisor)
1. H1: the BFF attaches the provider key to every caller, so anyone can reserve/settle/cancel for any player and mint players. Give each visitor a demo player session (signed HttpOnly cookie bound to one playerId, created on first visit); the BFF acts only for that player; the settle result and payout are computed server-side from `/v1/demo/matches/{id}/results` and the bet, never taken from the browser; `GET /api/demo/players` and bulk player creation are not reachable from the browser (the simulator runs server-side); per-IP rate limit on `/api/wallet/*` and `/api/demo/*`.
2. L1: forward `sec-fetch-site` (or check `Origin`) on non-GET BFF routes.
3. L3: `infra/prod/deploy.sh` makes the tunnel token world-readable (0444); use the container uid and 0400.
**Criteria:** red tests showing another player's wallet reachable before the fix; e2e still green; full workspace check green.
**Verification:** `node scripts/evidence.ts T40b bff -- scripts\pnpm.cmd --filter web test` plus the full check and the e2e run
**Dep.:** T28 · **Folders:** `apps/web`, `infra/prod` · **Size:** M

### - [x] T41 [S]: Deploy to BOSGAME (owner OK required) (2026-12-19)
**Done:** `935299a` deployed with the owner's OK; `*-T60prep-redeploy-bosgame-935299a-pass.txt`, `*-T60prep-public-smoke-935299a-pass.txt`; public load `*-T61-public-load.md`.
Domain/hostname on the owner's Cloudflare, its own tunnel (never the existing ones), WAF managed rules / Bot Fight / rate limiting off for the app and API hostnames, `/v1/*` not cached, deploy a tagged commit, external check of front, back office and API over HTTPS (spec 005 CA-7), smoke + short k6 run against the public URL.

### - [x] T42 [S]: README.md and README.es.md
How to run, demo credentials, architecture, risk rules and levels with rationale, p99 local vs public URL, money guarantees and how they are proved (links to evidence), decisions and alternatives, assumptions, AWS monthly cost, load test results, what is missing and how to solve it.

### - [x] T43 [S]: AI.md final pass
Tools, prompts that worked, answers discarded, how each was verified; consolidated from the per-task entries.

### - [x] T44 [S]: Demo video script
Under 5 minutes: a bet from the front, simulator activity, a rejection with the balance intact, back office explaining players' risk levels. Seed script for a reproducible demo.

### - [ ] T45 [S]: Final verification and rubric self-check
Full evidence run (all suites, k6, chaos) on the final commit and against the deployed URL; reconciliation clean; self-score per rubric area with gaps listed in the README.

### - [ ] T46 [S]: Publish (owner OK required)
Public repository with history, final push, deployment kept up until the review.

### - [x] T47 [A]: Match catalogue and more markets, settled exactly (owner request 2026-12-18)
The player front moves to a GANNAR-like sportsbook (T48), so the API serves several matches and more markets. References: `design/gannar/reference/screens/` (owner screenshots plus live captures of gannar.com).
- `GET /v1/demo/matches`: a seeded list of matches across a few leagues (league name, country code for the flag, kickoff, live/upcoming), every match keeps the T08/D108 rule: everything derives from its id, results through the HMAC secret. `GET /v1/demo/match` keeps working.
- Markets, all priced from the same seeded model the result is drawn from, and **all with exactly one winning selection for every outcome, no void and no push** (void/push markets are T50): 1x2, double chance, both teams to score, total goals over/under on .5 lines (0.5 to 5.5), each team's total on .5 lines, exact total goals (0..5, 6+), correct score (a grid plus "any other"), winning margin, European 3-way handicap (whole-goal lines).
- Owner decision 2026-12-18 ("mete todo"): the football model gets a **seeded match timeline** (goal minutes per team, corners and cards per team as their own seeded counts), so half-time, second half, half-time/full-time, interval results (00-15, 15-30, ...), result at minute 30/70, first goal, last goal, both halves over 0.5, corners 1x2 and handicap (3-way), first/last corner, cards 1x2 and first card are priced and settled from the same timeline. Record the model in a D1xx decision.
- Labels carry the line (owner review of T48: "Over"/"Under" showed without 2.5): every line market renders its line in the selection label, in en/es/pt.
- Settlement: one pure function per market, property test over every score 0..10 x 0..10 that exactly one selection of each market wins; payout math unchanged; BFF settle and the simulator use the same functions. Risk: liability and signals keep working per market (check event liability keys).
- Contract additive (packages/contracts + openapi), red tests first, nestjs-doctor stays at the bar, k6 reserve scenario still passes its thresholds.
**Dep.:** T41e · **Folders:** `apps/api`, `packages/contracts`, `apps/simulator` (market choice) · **Size:** L

### - [x] T48 [B]: Sportsbook UI like gannar.com (built on the current DemoMatch contract; T47 markets drop in, D917) (owner request 2026-12-18)
Match list and event page close to gannar.com (`design/gannar/reference/screens/`), on the T47 contract:
- Sports submenu in the drawer like the reference (icons on every row) with only real entries: Football, Live, Upcoming, History (my bets). Top sport tabs row with Football selected; breadcrumb chips (Home > Football > league > match).
- Match card like the reference (date/time with ball icon, flag + country - league, two team rows, market label with arrows that cycle the card's markets, three odds buttons with odds in green above a truncated label); list sections Live / Today / Tomorrow / Upcoming with counts, "by league / by time" toggle.
- Event page: header bar with teams, market groups as collapsible cards (star icon, title, minus), selections as wide buttons with label left and odds right in green, 2 or 3 columns, selected state brand blue; bet slip panel on the right (desktop) or bottom sheet (mobile) with tabs Slip / My bets, keeping the current reserve->debit flow and settle.
- Loading state: the circular brand-blue spinner of the reference.
- Host routing (T41f) and smoke updated for the new routes; i18n en/es/pt; a11y; react-doctor zero findings; Playwright e2e for list -> event -> bet -> settle.
**Dep.:** T41f, T47 contract (types first) · **Folders:** `apps/web`, `packages/ui`, `packages/i18n` · **Size:** L

### - [x] T48b [B]: Football list page redone as the GANNAR list (owner rejected the T48 list, 2026-12-18, D919)
Per `design/gannar/reference/list-page-spec.md`: breadcrumb chips, featured carousel with arrows, time tabs with counts, by league / by time, two market column dropdowns over the odds columns, league group headers (star, flag, name, collapse) and one row per match (star, LIVE badge with minute or date and time, flag and league, teams with live score, 3 + 2 odds, chevron). Live clock and country code optional from the T47 contract. Mobile: swipe carousel, stacked columns.
**Dep.:** T48, T47 contract · **Folders:** `apps/web`, `packages/i18n` · **Size:** M

### - [x] T48c [B]: List polish and the owner's side menu icons (owner review of T48b, 2026-12-18, D920)
Wider carousel cards with readable odds; Radix Select dropdowns; double chevron next to market labels; flags GB-ENG, US, CO, AR, BR, PT, ES, IT, DE, FR, NL; stars in localStorage with a versioned key; committed ten-match fixture (four live) with e2e and axe; side menu with the owner's `sports.svg`/`football.svg` and `sidebar-items.md`.
**Dep.:** T48b · **Folders:** `apps/web`, `packages/i18n` · **Size:** M

### - [x] T48d [B]: Gaps left against owner-14 (supervisor review of T48c, 2026-12-18, D921)
255 px carousel cards with full-width odds; `Country - League` with i18n names; chevron-down expand link; `1H | 38:00` live clock; decorative stat icons in live rows.
**Dep.:** T48c · **Folders:** `apps/web`, `packages/i18n` · **Size:** S

### - [x] T48e [B]: Four whole cards at 1920 and the league whole in live rows (supervisor, 2026-12-18, D922)
**Dep.:** T48d · **Folders:** `apps/web` · **Size:** S

### - [x] T53 [B]: Back office in GANNAR style, every page checked (supervisor, 2026-12-18)
GANNAR header, tokens, fonts, pointer cursor, focus rings and icons on login, overview, players, player detail (level, signals, analysed requests), decisions with the explanation, rules editor and change history. Screens at 1440 and 390 in `docs/test-evidence/T53-screens`; no sideways overflow, readable tables on mobile, empty / error / loading states like the front; axe zero violations on every page; i18n en/es/pt complete on those pages. No `apps/api`, no `lib/player`; data the API does not give is reported, not worked around.
**Dep.:** T48e · **Folders:** `apps/web`, `packages/i18n` · **Size:** M

### ~~T49 [A then B]: More sports (owner decision 2026-12-18)~~ (dropped by the owner, 2026-12-19)
Each sport with its own seeded model, its results drawn from the same model, the same "exactly one winner" property test: basketball (NBA-style points, moneyline, .5 spreads and totals), tennis (best of 3 sets, match winner, set betting, total games .5), ice hockey and baseball (Poisson, 3-way and moneyline, .5 totals), volleyball (sets), e-sports (best of 3 maps). The UI sport tabs and submenu list them with their icons. Lane A models and settlement, then lane B the screens.
**Dep.:** T47, T48 · **Size:** L

### ~~T50 [A]: Void and half outcomes (draw no bet, Asian handicap)~~ dropped by the owner (2026-12-18)
Not built: these markets refund the stake or half of it, a new money path where an error is a wrong charge (automatic fail). Recorded as a known limitation in the README, with how it would be done (VOID/HALF outcomes, outcome table in spec 003, property tests over every quarter line, crash and settle-storm reruns).

### - [x] T52 [A]: Demo currency USD (owner decision 2026-12-18: GANNAR is Colombian, USD chosen over COP)
Amounts keep their numbers (USD ~ EUR, no rescaling of balances, rule-set limits or k6 amounts); only the currency changes, end to end: contracts, wallet and ledger currency, demo seed and players, BFF and UI formatting ("$" per UI locale), simulator, k6 checks, tests and README. Production data: an audited migration that moves the existing demo wallets, holds and ledger to USD in one transaction (or a documented reset of demo data with the owner's OK), reconciliation clean before and after. Red tests first; T15 crash test and k6 reserve rerun.
**Dep.:** T47 · **Size:** M

### - [x] T47a [A]: Fixes of the independent T47 review (C1, C2, H1, H2, M1-M4, lows) (2026-12-18)
Each finding has a red test saved first: C1 settle leak + closed event (`event-closing.test.ts`, `handlers.test.ts`), C2 (`same-event-legs.test.ts`), H1/H2/M1/M2/M3/lows (`t47a-review.test.ts`), M4 (`handlers.test.ts`), catalogue list route (`handlers.test.ts`). Decisions D134-D136.
**Dep.:** T47 · **Size:** M

### - [x] T47b [A]: Fixes of the second review of T47a (N1-N4) (2026-12-18)
N1 legacy tickets and a client-chosen time, N2 a global closing, N3 closing not serialised with the settle, N4 results of the instance in play. Red tests first (`demo.http.test.ts`, `t47b-generator.test.ts`, `event-closing.test.ts`, `handlers.test.ts`). Decisions D137, D138.
**Dep.:** T47a · **Size:** M

### - [x] T47c [A]: Fixes of the third review (live pricing cost, upgrade from 18de93a, instance boundary, anonymous view) (2026-12-18)
Live prices keyed by state with a work budget and a benchmark (`bench/live-pricing.ts`), `legacy_bets` so the bets 18de93a left open settle as it would have, `pricedAt` checked against the database instance, the anonymous view decided. Red tests first (`t47c-live-cost.test.ts`, `legacy-upgrade.test.ts`, `instance-boundary.test.ts`, `handlers.test.ts`). Decisions D139-D141.
**Dep.:** T47b · **Size:** M

### ~~T51 [A+B]: Promotions and extras (owner decision 2026-12-18, lowest priority)~~ (dropped by the owner, 2026-12-19)
Boosted odds cards ("+20% / Mega Boost": the boosted price is the one reserved, and liability and risk see the boosted payout), booking codes (save a slip, load it by code; no money effect), gamification panel (challenges computed from the player's real bet history; no money effect).
**Dep.:** T48 · **Size:** M

### - [x] T54 [A]: Hot-event liability and the remaining race cases (from the comparison with other public solutions, 2026-12-18)
Measure before changing: a k6 scenario where all bets go to one event and one market at 1,000 rps, with event liability on 1 counter and on K sharded counters (K = 8), and save both runs. If 1 counter degrades p99, shard it, with the cap check still exact (a fast path on one shard, and when it is near the cap a slow path that locks every shard in order), and keep the experiment as the evidence for the decision. Tests, each red first: (1) cancel arrives before its reserve: the late reserve is rejected and no funds stay held; (2) settle arrives while the reserve transaction has not committed yet: the result is never lost, so the bet ends settled exactly once, through the inbox or the implicit debit; (3) reusing a reserve key with any other field changed (payout, selections, odds) gives IDEMPOTENCY_CONFLICT. Also: `/health` shows the deployed commit; a reconciliation check of the invariants is saved after every k6 and chaos run.
**Dep.:** T47b · **Size:** M

### - [x] T55 [B, whole task]: Player login, no sign-up (owner decision 2026-12-18; moved entirely to lane B by the owner to shorten the lane A critical path. Lane B gets an exception for this task only: the players auth migration, the apps/api auth endpoints and apps/web/lib/player/*)
Owner choices: there are fixed demo player accounts and no registration. Their credentials are public on purpose (simulated money): they are shown on the login page and in the README. Anyone can browse matches and odds without a session, like gannar.com. Picking an odd or placing a bet asks the player to log in.
- **Server part** (`apps/api`, `apps/web/lib/player/*`, done by lane B under the exception):
  - Seed 5 demo players `player1`..`player5`, each with the demo password and its own wallet, through a migration.
  - Store the passwords hashed with scrypt or argon2, compared in constant time. Return the same error and timing for an unknown user and for a wrong password.
  - Rate limits: per IP, plus a per-account backoff (no hard lockout, so one person cannot lock reviewers out).
  - BFF routes `POST /api/player/login {username, password}` returns a JWT in a cookie, never in localStorage. Owner asked for JWT. The JWT:
    - is signed HS256 with `PLAYER_JWT_SECRET` (generated by deploy.sh, never in the repo) through `jose`;
    - is verified with the algorithm pinned, issuer, audience and exp checked;
    - has claims `sub` = player id, `jti`, `ver`;
    - lasts 8 h;
    - travels in a `__Host-` httpOnly, Secure, SameSite=Lax cookie.

    Logout and revocation: `players.token_version` is bumped on logout. A token whose `ver` is lower is rejected, so a stolen token dies at logout and does not wait for expiry. The current HMAC `__Host-demo_player` cookie (session.ts) is replaced., `POST /api/player/logout`, `GET /api/player/me` (`{username, balance}` or 401).
  - Betting, wallet, bets and settle require that session. Remove anonymous session creation.
  - Each player's per-player demo outcomes (T47b) are keyed by the account.
  - The simulator and k6 use the provider API and are unaffected; check this.
- **Lane B** (`apps/web` UI):
  - `/login` page in GANNAR style with i18n en/es/pt. It has no sign-up link and shows a "Demo accounts" box with the usernames and the password.
  - The header shows "Log in" instead of the balance and account menu when there is no session.
  - Clicking an odd or "Place bet" without a session opens the login page and returns to the same page afterwards.
  - Logout lives in the account menu. axe and e2e cover the login, a wrong password, logout and the redirect back.
- The back office operator login stays separate and unchanged.
**Dep.:** T47c, T53 · **Size:** M. Lane A stays out of the login and session files (session.ts, signing.ts, the auth migration) until T55 is merged.

The tasks below come from [docs/plan-to-100.md](docs/plan-to-100.md) (owner goal 2026-12-18: 100/100). New rule: every change to money or demo results gets an independent adversarial review before it is merged.

### - [x] T66 [A]: Separate database roles for the player path and the back office (owner decision 2026-12-18)
The play app and the back office keep sharing one PostgreSQL database: the back office has to see decisions as they happen, and the rules it edits apply on the next bet (CA-8). Each side gets its own least-privilege role.
- `gannar_app` (player and provider path) keeps the money functions.
- A new NOLOGIN group `gannar_backoffice`, with a login role in it, gets:
  - SELECT on players, wallets, bets, decisions, level history, rule sets and audit;
  - EXECUTE only on the functions that change rules, overrides and operator data;
  - no INSERT, UPDATE or DELETE on wallets, ledger, bets or operations;
  - no EXECUTE on the wallet money functions.
- The API opens a second pool with that role for the back office module only. Its credentials are generated by deploy.sh into `.env` and never committed.

**Acceptance:**
- Integration tests prove that the back office role cannot write wallets, ledger, bets or operations, and cannot call wallet_reserve, debit, settle or cancel.
- The back office still works end to end: e2e and axe pass.
- The money hot path is unchanged.
- The diagrams and threat model are updated (T62).

**Verify:** money checks list (conventions/04) plus the back office e2e.
**Dep.:** none · **Size:** M

### - [x] T67 [A+B]: Live matches simulated in real time, and a coherent fixture list (owner request 2026-12-18)
**Done:** lane A and lane B merged, reviewed and deployed.
Owner choices: a demo match is accelerated to **30 real minutes** (90' plus half-time; 1 match minute ≈ 20 s). The player's **settle button stays**, so outcomes stay per player (T47b).

Problems seen on prod (owner screenshot):
- The same team plays twice within hours (Pumas del Tolima at 18/12 21:30 and 19/12 13:00; Titanes de Bogotá live now and again tomorrow).
- Teams do not belong to their league (Academia Pampa in the Premier League, Sporting Bahía in LaLiga).
- A match at "2M | 90:00" is still shown live, with every market as a dash.
- The clock seconds are always :00.

**Lane A:**
- Each league has its own team pool, with names that fit its country.
- The catalogue never schedules a team twice inside a window of at least 3 days.
- The kickoffs are staggered so that matches are always starting, in play and finishing.
- The match clock runs with seconds on the accelerated scale.
- The lifecycle is pre-match → 1H → HT → 2H → FT, then finished. A finished match leaves the live list and is no longer bettable.
- Each player's timeline exposes its events so far: goals, cards and corners with their minute.
- Prices move with the state, under the existing work budget.
- After a goal or a red card, markets are suspended for a few seconds, then repriced.
- Everything stays derived from the same seeded HMAC timeline. Settlement and exactly-once do not change.

**Lane B:**
- The list, the cards and the event page refresh live: a TanStack Query refetch every few seconds, paused while the tab is hidden.
- The clock ticks with seconds.
- Odds that change flash up or down, like gannar.com.
- A goal shows on the scoreboard and in a short event feed.
- Suspended markets show a lock.
- If a pick's odds change before placing, the slip shows "odds changed" and asks to accept.
- A finished match shows FT with its final score.
- Everything is i18n en/es/pt and passes axe.

**Acceptance:**
- A property test: no team plays twice inside 3 days, and every team belongs to its league.
- A finished match is never shown as live and never offered.
- An e2e with a mocked clock follows one match from kickoff to FT: score, odds and suspension change, and settle works.

**Dep.:** T55b (B) · **Size:** L (split A/B)

**Before merge and deploy (supervisor, review of a9ea96d):**
- Migrations of this task are renumbered above `1766016003100`: prod already applied it and `db/migrate.ts` runs with `checkOrder`. A test upgrades from 3100.
- The deploy stops the old API replicas before migrating, so no open bet escapes the pre-fixture marking.

### - [x] T68 [B]: Bet slip when a pick is gone or its price moved (found 2026-12-18)
**Acceptance:**
- A pick no longer offered is shown as such, Place bet is disabled and it can be removed; the BFF answers `MARKET_SUSPENDED`, not `VALIDATION_FAILED`.
- The BFF never places at a price the player did not see: the browser sends the odds it shows and gets `ODDS_CHANGED` if they differ.
**Verify:** lane B checks plus the money checks of conventions/04, red run saved first.
**Dep.:** T67 · **Size:** S

### - [x] T69 [B]: A retried bet is the same bet (review of T68, 2026-12-18)
**Done:** merged and deployed.
**Acceptance:**
- The browser sends one key per bet attempt and the BFF derives `reserveId` from it; it looks that bet up before the odds check, so a retry after a price move reports the existing bet. A lost debit answer keeps the ticket.
- An empty slip does not poll `/api/demo/match?matchId=`.
- With two or more picks the slip explains why it cannot place them instead of getting a 400.
- A suspended market is checked before the price, so the API records the refusal.
**Verify:** lane B checks plus the money checks of conventions/04, red run saved first.
**Dep.:** T68 · **Size:** S

**Merge condition for T67/T68:** `apps/api/src/demo/demo-price-guard.ts` keeps lane A's version (it refuses suspended markets).

### - [x] T56 [A]: Risk counters in the money transaction
Move the player risk counter update (D121) into the same PL/pgSQL transaction as the money commit, so the lag and the counter lost on a crash disappear.
**Acceptance:**
- A crash between the money commit and the counters no longer loses events, proven with the T15 harness.
- The velocity cap holds under a same-player burst.
- p99 is measured before and after. If the cost is above 20% of the p99 budget, keep D121 and record the measurement instead.
**Verify:** full checks, T15 crash test, k6 same-player-burst and reserve at full rate on a quiet machine, all saved.
**Dep.:** T54 · **Size:** M

### - [ ] T58 [A]: 1,000 req/s with one replica down (CA-6)
Today the service sheds above about 700 req/s offered with one of three replicas down. Fix this by tuning the pool sizes, the Node workers and Caddy, or by running 4 replicas with the cost updated in the README and the AWS model.
**Acceptance:** the chaos suite at 1,000 req/s offered with one replica killed mid-run has 0% 5xx beyond the kill window, p99 < 300 ms and clean reconciliation.
**Verify:** chaos runs saved; the D119 amendment is reverted to the 1,000 default.
**Dep.:** T54 · **Size:** M
**State (2026-12-18, D147): not met.** Shed threshold 300 and the 1,000 default are in; 0% errors and p99 < 300 ms do not hold in every run. Untried: 4 replicas, or separate disk/host for PostgreSQL. Waiting for the supervisor's call.
**Update (2026-12-19, code of `935299a`):** `kill-replica` and `replica-down` at the offered rate passed twice in a row (100% success, reserve p99 under 300 ms; `*-T60-chaos-all-pass.txt`, `*-T60-chaos-all-2-pass.txt`), which meets the acceptance in these two runs. The earlier runs did not (3/5 and 2/6, D147).
**Update (2026-12-20 UTC, T126):** the chaos suite passed again after a Docker restart (`*-T125-chaos-after-docker-restart-pass.txt`); the run before it on the same code failed `replica-down`. One good run: not ticked.

### - [x] T59 [A]: Public p99 < 300 ms on every route
Public latency today: settle p99 846 ms, bet 355 ms. Profile it with the per-stage timings (CA-17): BFF, API, DB, tunnel. Fix what belongs to us. Keep the tunnel overhead separate in the report.
**Acceptance:** `scripts/latency-public.ts` gives p99 < 300 ms on bet, settle and wallet, or the remaining gap is shown to be the network path, with per-stage evidence.
**Verify:** before and after runs saved; redeploy only with the owner's OK.
**Dep.:** redeploy after T47b · **Size:** M
**State (2026-12-19, T96): acceptance met.** From BOSGAME through Cloudflare, bet p99 77 ms, wallet 63 ms, settle 39 ms (only n=5, thin): `20261219T0627-T59-latency-public-from-bosgame-pass.txt`. From the owner's PC, bet p99 was 305 ms (those 449 bets were all refused, `EVENT_CLOSED`, and settle was not measured), with our origin at p99 104 ms and the path without our origin (`probe-edge`) at p99 269 ms: `20261219T0601-T59-latency-public-after-probe-fix-FAIL.txt`.

### - [ ] T60 [S]: Clean full-rate measurement
Pause both agents. Run the whole k6 suite at full rate on main, then reconciliation, then the chaos suite. The README load numbers and their links are updated from these runs.
**Acceptance:** all thresholds pass, and nothing is lowered.
**Dep.:** T54, T56, T58 · **Size:** S
**State (2026-12-19): run, not fully met.** On the code of `935299a`: `reserve-1000rps`, `same-player-burst`, `retry-storm` and `settle-storm` pass (`*-T60-k6-all-full-rate-FAIL.txt`). `hot-event` with K = 8 passes p99 and errors but fails `dropped_iterations` on this machine (`*-T60-k6-hot-event-k8-FAIL.txt`); the failure with K = 1 is not the production setting. Chaos passed twice; `restart-stack` keeps the money intact and crosses k6 thresholds while PostgreSQL is down. READMEs updated (T91).
**Update (2026-12-20 UTC, T126):** on the clean machine four of five pass in one go (`*-T125-k6-all-clean-machine-FAIL.txt`); `hot-event` fails after `reserve-1000rps` while its holds expire (D158) and passes alone once. Not ticked.

### - [ ] T61 [S]: Load through the public URL
k6 from a machine outside the home network sends ramped load to the public URL through the provider API, using a reviewer key that is revoked afterwards. Report the throughput where the tunnel or the uplink saturates, plus p99, 5xx and reconciliation.
**Owner decision 2026-12-18:** approved. The source machine and the time window still have to be agreed when the task starts.
**Tooling done 2026-12-19 (D152):** `loadtest/k6/src/public-load.ts`, `node loadtest/run.ts public --url ...`, `docs/public-load-test.md`. The run itself (source machine, time window, evidence) is still pending, so the task stays open.
**Provider run 2026-12-19 (recorded by T98):** `*-T61-provider-load-public-100rps-pass.txt`, `scripts/review-traffic.ts` (not k6), provider API through Cloudflare and the tunnel at about 100 req/s for 180 s: 19,500 requests, p99 140 ms, no 5xx, reconciliation clean. Still open: the source shares the server's public IP (not outside the home network), the rate was not ramped to saturation, 1,000 req/s through the public URL is not proven, and the run records no key revocation.
**Dep.:** T59 · **Size:** S

### - [x] T62 [B]: Diagrams up to date
Diagram 1 gets the player login, the per-player demo outcomes, the closed events and the sharded event liability. Diagram 2 adds the cost of the replica count chosen in T58 and of logs and metrics. The consistency test checks that the diagrams, the README and the compose file agree.
**Dep.:** T54, T55, T58 · **Size:** S

### - [ ] T63 [A+S]: AWS proof run (optional, owner decision)
An IaC stack (CDK or Terraform) matching diagram 2: ALB, ECS Fargate, RDS Multi-AZ. Deploy it for a few hours, run the k6 suite from an EC2 instance in the same region at 1,000 req/s, add the chaos test with a task killed, run reconciliation, save everything, then tear it down. The README states the real cost of the run.
**Owner decision 2026-12-18:** pending. Not started until the owner decides.
**Dep.:** T60 · **Size:** L

### - [x] T64 [B]: Back office live operations view
A page with the last 5 minutes of req/s, p50/p95/p99 per stage, rejections by reason code, and the worst 10 decisions with their explanation. Data comes from `/metrics` and the decision log, with no new money path. It serves CA-17 and the video.
**Dep.:** T53 · **Size:** M

### - [x] T65 [S]: Reviewer guide
A README section, in en and es, for reviewers. It covers:
- URLs and demo accounts;
- how to see a rejection with the balance intact;
- how to run the simulator and the k6 script against the public URL with a key sent privately;
- the per-IP limits and why they exist;
- where every CA is proven.
**Dep.:** T55, T60 · **Size:** S
**Done (T94, 2026-12-19):** "For reviewers" section in both READMEs plus `docs/reviewer-guide.md`. The k6 provider command against the public URL is documented but has not been run. T60 stays open.

### - [x] T75 [B]: "Known limits and honest numbers" in the READMEs (2026-12-19)
Section in `README.md` and `README.es.md`: K = 8 shards and the event cap (D142, D151), the T58 target not met in every run (D147), the public load test at 5 req/s (`docs/public-load-test.md`), the T61 result from the owner's PC, native date inputs, the anonymous `GET /api/player/me` 401.
**Done:** commit `1c3e723`, merged `1e5c271`; `*-T75-typecheck-pass.txt`, `*-T75-lint-pass.txt`. Docs only, no red step (conventions/13). Lane A's T75 (latency probe) is a different task with the same number: see the loop log of lane A.

---

## Spec coverage (specs/001 CA -> tasks)
| 001 CA | Tasks |
|---|---|
| CA-1 rejected keeps balance | T04, T24, T28 |
| CA-2 balance >= 0 and rules under concurrency | T04, T11, T16 |
| CA-3 retries never duplicate money | T06, T11, T16 |
| CA-4 results survive failures, out of order exactly once | T05, T15 |
| CA-5 p99 < 300 ms at 1,000 req/s | T16, T18 |
| CA-6 survives one instance down / restart | T14, T17, T41 |
| CA-7 documented risk model | spec 002, T42 |
| CA-8 runtime limits, history | T09, T12, T26 |
| CA-9 explainable decisions | T04, T12, T26 |
| CA-10 public HTTPS URL | T19, T41 |
| CA-11 public repo with history | T46 |
| CA-12 two diagrams | T20, T29 |
| CA-13 README | T42 |
| CA-14 load test + results | T16, T17 |
| CA-15 AI.md | every task, T43 |
| CA-16 video | T44 |
| CA-17 logs explain rejections and latency | T13 |
| CA-18 i18n en/es/pt, English repo | T22, T23 |

## Final deliverables checklist
- [ ] Public HTTPS URL (front + back office) · [ ] Public repo with history · [ ] Two diagrams · [ ] README (en + es) · [ ] Load test + results · [ ] AI.md · [ ] Video <= 5 min · [ ] Review traffic cannot break it: no duplicate charge, no negative balance, no broken rule

## Loop log - supervisor
| Date | Task | Commit | Evidence | Note |
|---|---|---|---|---|
| 2026-12-17 | setup | 5b2f997 | `20261217T2336-T00-selftest-pass.txt` | Base: conventions, loop, skills, scripts |
| 2026-12-17 | T00 | (this commit) | `*-T00-openapi-lint-*.txt` | Specs 002-005, contract, plan with lanes |

## Loop log - lane A
| Date | Task | Commit | Evidence | Note |
|---|---|---|---|---|
| 2026-12-19 | T125 | (this commit) | `*-T125-k6-all-full-rate-FAIL.txt`, `*-T125-chaos-all-FAIL.txt`, `*-T125-crash-mid-batch-pass.txt`, `*-T125-hot-event-k8-3runs-FAIL.txt`, `*-T125-ab-reserve-*`, `*-T125-disk-vs-tmpfs-*`, `*-T125-full-*` | Full rate on `db353d0` not met (reserve p99 467.8 ms, `hot-event` drops, replica-down); money exact everywhere; machine stalls, old code fails too (D167). T58 and T60 stay open |
| 2026-12-20 | T126 | (this commit) | `*-T126-links-pass.txt`, `*-T126-full-*` | Docs only: clean-machine runs quoted (four of five pass, chaos passes), failed runs kept, expiry limitation stated, self-check 81; T58 and T60 not ticked |
| 2026-12-20 | T127 (part 1) | (this commit) | `*-T127-single-wait-*`, `*-T127-expiring-*`, `*-T127-crash-mid-batch-pass.txt`, `*-T127-test-*`, `*-T127-smoke-prod-*` | One wait per event counter (D168); reproduction passes once (p99 195 ms, 52 dropped), control without expiry still fails; `all` twice, `chaos all` and the document update wait for a quiet machine |
| 2026-12-20 | T129 | (this commit) | `*-T129-early-other-player-*`, `*-T129-test-api-*`, `*-T129-test-others-pass.txt`, `*-T129-lint-final-pass.txt`, `*-T129-lock-cost-*`, `*-T129-crash-mid-batch-pass.txt`, `*-T129-smoke-prod-pass.txt`, `*-T129-k6-reserve-30pct-pass.txt` | Race reproduced (12 of 12) and closed with a lock on the reserveId (D169); no measurable cost; 807 API tests, crash test, k6 at 30% with reconciliation green |
| 2026-12-20 | T133 | (this commit) | `*-T133-function-grants-*`, `*-T133-closing-lock-order-inverted-red-FAIL.txt`, `*-T133-full-pass.txt`, `*-T133-lint-root-pass.txt`, `*-T133-check-quality-pass.txt`, `*-T133-smoke-prod-pass.txt`, `*-T133-crash-mid-batch-pass.txt`, `*-T133-k6-reserve-30pct-pass.txt` | F1 confirmed and closed: EXECUTE is deny by default (D170); F2: lock-order test added. `*-T133-k6-reserve-30pct-FAIL.txt` (02:07) is a launch without the stack or PROVIDER_KEY |
| 2026-12-20 | T134 | (this commit) | `*-T134-links-pass.txt`, `*-T134-full-*`; figures from `*-T127-clean-*`, `*-T128-*` | Docs only: quiet-PC and demo-host load results written up, failed runs kept, not stable run to run, demo host about 200 to 300 req/s, self-check 80. No load run; T58 and T60 not ticked |
| 2026-12-20 | T135 | (this commit) | `*-T135-daily-loss-*`, `*-T135-test-pass.txt`, `*-T135-typecheck-pass.txt`, `*-T135-lint-pass.txt`, `*-T135-web-test-pass.txt`, `*-T135-check-quality-pass.txt`, `*-T135-smoke-prod-pass.txt`, `*-T135-crash-mid-batch-pass.txt`, `*-T135-reserve-cost-*` | Daily net loss limit per player, 25,000 at LOW (D171, spec 002 CA-9); lane A edited `apps/web` (rules editor list) and `packages/i18n` for it. No load run; web e2e left to the merge |
| 2026-12-20 | T139 | (this commit) | `*-T139-races-red-FAIL.txt`, `*-T139-races-pass.txt`, `*-T139-daily-loss-naive-red-FAIL.txt`, `*-T139-level-scaling-naive-red-FAIL.txt`, `*-T139-full-*`, `*-T139-lint-*`, `*-T139-smoke-prod-*`, `*-T139-crash-mid-batch-*` | T135 review findings (D172): level read once, replay answers before the wallet lock, counter day = ledger row day. The migration was fixed in place (not applied anywhere) |
| 2026-12-20 | T140 | (this commit) | `*-T140-close-red-FAIL.txt`, `*-T140-close-pass-*`, `*-T140-full-*`, `*-T140-lint-*`, `*-T140-smoke-prod-*` | Last notes of the T139 review (D173): old reserve function closed to `gannar_app`, live-bet daily limit test, `DAILY_LOSS_MISMATCH` in reconciliation, back office can read the counter, stall tooling header corrected |
| 2026-12-20 | T147 (experiment) | (this commit) | `*-T147-round-trips-red-FAIL.txt`, `*-T147-risk-final-pass.txt`, `*-T147-full-*`, `*-T147-lint-*`, `*-T147-quality-pass.txt` | Risk update in 2 messages instead of 3 to 7 (D178); on `perf/T147-risk-round-trips`, not to be merged until the load is measured |
| 2026-12-19 | T122 | (this commit) | `docs/predeploy-review.md` | Pre-deploy review of 4dac5b4..main: GO; four low or info findings (F1-F4), no code changed |
| 2026-12-19 | T124 (B) | (this commit) | `*-T124-stale-slip-red-FAIL.txt`, `*-T124-stale-slip-pass.txt`, `*-T124-load-scripts-red-FAIL.txt`, `*-T124-k6-plan-red-FAIL.txt`, `*-T124-e2e-*`, `*-T124-full-*` | A pick keeps the kickoff the player saw; the BFF and the slip refuse another fixture of the same id (F1, D948) |
| 2026-12-19 | T123 | (this commit) | `*-T123-deploy-guard-red-FAIL.txt`, `*-T123-deploy-guard-pass.txt`, `*-T123-deploy-script-red-FAIL.txt`, `*-T123-deploy-script-pass.txt`, `*-T123-full-pass.txt`, `*-T123-root-pass.txt` | `deploy.sh` refuses a tree older than the database before changing anything, and `deploy-bosgame.ts` runs the script of `HEAD` (F3, D166); runbook step 5 corrected (F4) |
| 2026-12-19 | T120 | (this commit) | `*-T120-risk-analysis-before-pass.txt`, `*-T120-risk-analysis-after-pass.txt`, `*-T120-lint-pass.txt`, `*-T120-full-pass.txt` | Root lint green again: `bench/risk-analysis.ts` restructured, no rule change; printed numbers identical |
| 2026-12-19 | T117 | (this commit) | `*-T117-risk-analysis-pass.txt`, `*-T117-typecheck-pass.txt`, `*-T117-lint-pass.txt`, `*-T117-risk-tests-pass.txt` | `docs/risk-justification.md`: loss bounds, thresholds, rates over 200 seeds; casual false positive 19% in 15 min, defaults kept (D165); no rule change. Full suite not run (lane B e2e running) |
| 2026-12-19 | T116 | (this commit) | `*-T116-public-surface-red-FAIL.txt`, `*-T116-public-surface-pass.txt`, `*-T116-audit-all-pass.txt`, `*-T116-audit-prod-pass.txt`, `*-T116-full-*` | Security review of the public surface: no High or Medium; two Lows fixed in the API (unstorable text gave 500, `/ready` queued one pool client per request, D164); web Lows listed |
| 2026-12-19 | T115 | (this commit) | `*-T115-quality-gate-after-fix-pass.txt`, `*-T115-typecheck-lint-pass.txt`, `*-T115-risk-tests-pass.txt` | `docs/publish-check.md`: no real secret; P1-P8 need the owner's decision. Gates pass (nestjs-doctor 100). Full test suite not run |
| 2026-12-18 | T01 | (this commit) | `20261218T0020-T01-scaffold-pass.txt` | Monorepo, Nest/Fastify skeleton, /health, /ready, dev Postgres, Dockerfile (built and smoke-tested) |
| 2026-12-18 | T02 | (this commit) | `20261218T0028-T02-contracts-pass.txt` (red: `20261218T0024-T02-contracts-red-FAIL.txt`) | zod schemas for all 41 component schemas + every JSON body, enum/shape/example parity with the OpenAPI file, bigint money/odds helpers + payout rule (D101), fast-check property tests; scripts/ back under ESLint/Prettier/tsc. Delegated to one Sonnet subagent, re-verified by me |
| 2026-12-18 | T03 | (this commit) | `20261218T0045-T03-schema-pass.txt` (red: `20261218T0040-T03-schema-red-FAIL.txt`) | 16 tables via node-pg-migrate SQL, wallet/ledger/operation/bet constraints, append-only triggers, enum parity with contracts, rule set v1 (K = 1), operators from env hashes; 74 DB tests, one database per file (D102). API image now installs prod deps from the lockfile and ships migrations (built and smoke-tested) |
| 2026-12-18 | T04 | (this commit) | `*-T04-reserve-pass.txt`, `*-T04-reserve-red-FAIL.txt`, `*-T04-reserve-naive-red-FAIL.txt`, `*-T04-full-pass.txt` | wallet_reserve + POST /v1/wallet/reserve, 55 tests, D103. Opus subagent. Open: compiled API cannot load `contracts` at runtime (needs build output + dependency + Dockerfile) |
| 2026-12-18 | T04a | (this commit) | `*-T04a-image-pass.txt`, `*-T04a-image-red-FAIL.txt` | `contracts` builds to `dist` (D104), dependency of api, Dockerfile builds/copies it; image answers /ready and reserve. Sonnet, direct |
| 2026-12-18 | T05 | (this commit) | `*-T05-operations-pass.txt`, red/naive-red runs `*-T05-*-red-FAIL.txt` | wallet_debit/settle/cancel, implicit debit, parking + drain, tombstone, expiry SKIP LOCKED; D105. Opus subagent, 77 tests green, naive variants fail |
| 2026-12-18 | T06 | c3b1a3a | `*-T06-idempotency-pass.txt`, `*-T06-idempotency-red-FAIL.txt`, `*-T06-idempotency-naive-red-FAIL.txt`, `*-T06-conflict-naive-red-FAIL.txt`, `*-T06-full-pass.txt` | CA-3/4/5 proven (100 concurrent reserves, replays after restart, 409 conflicts); odds normalised in reserve fingerprint (D106) |
| 2026-12-18 | T07 | (this commit) | `*-T07-reconciliation-pass.txt`, `*-T07-reconciliation-red-FAIL.txt`, `*-T07-reconciliation-detects-corruption-red-FAIL.txt`, `*-T07-full-rerun-pass.txt` | Reconciliation service (one SQL snapshot), GET /v1/backoffice/reconciliation, assertReconciled helper wired into money tests; corruption detected (D107) |
| 2026-12-18 | T09 | (this commit) | `*-T09-rules-pass.txt`, `*-T09-rules-red-FAIL.txt`, `*-T09-rules-concurrency-naive-red-FAIL.txt`, `*-T09-full-pass.txt` | Versioned immutable rule sets: validation, publish with baseVersion (STALE→409, one of 12 concurrent wins), audit with diff, cache via LISTEN/NOTIFY + 5 s poll (D109). HTTP routes wait for T12. |
| 2026-12-18 | T09a | (this commit) | `20261218T0815-T09a-stable-pass.txt` (red: the main `*-T09-merged-main-*FAIL.txt` runs), `*-T09a-full-pass.txt` | Toolchain container joins the dev compose network and reaches Postgres by service name (fallback `host.docker.internal`); globalSetup drops stale `gannar_t_<epoch>_*` databases; `scripts/repeat.ts`; 5 consecutive full runs green (D110). Sonnet, direct |
| 2026-12-18 | T10 | (this commit) | `20261218T0923-T10-risk-red-FAIL.txt`, `*-T10-risk-pass.txt`, `*-T10-risk-rerun-pass.txt`, `*-T10-full-rerun-pass.txt` | Seven signals, score, levels, 15 min cool-down, audited override, level history (D111) |
| 2026-12-18 | T12 | (this commit) | `20261218T0947-T12-backoffice-api-red-FAIL.txt`, `20261218T0954-T12-roles-naive-red-FAIL.txt`, `20261218T0956-T12-backoffice-api-pass.txt`, `20261218T0958-T12-full-pass.txt` | Back office API: argon2id login (built-in `crypto.argon2`), rate limit, `__Host-bo_session`, deny-by-default roles, players/decisions/rules/override/overview/SSE/reconciliation/dead letters, demo accounts by migration; every route tested for 401, writes for viewer 403 (D112). Opus subagent |
| 2026-12-18 | T18 | (this commit) | `20261218T1147-T18-baseline-FAIL.txt`, `*-T18-measure-*.md`, `20261218T1149-T18-expiry-batches-red-FAIL.txt`, `20261218T1149-T18-expiry-batches-pass.txt`, `20261218T1155-T18-expiry-batch-25-pass.txt`, `20261218T1204-T18-k6-all-pass.txt`, `20261218T1216-T18-tuned-pass.txt`, `*-T18-full-*.txt` | Measured the full-rate failure: the expiry batch of 500 locked wallets and every event row; batches of 25 + drain loop. Reserve p99 837 -> 62-81 ms, 0 sheds, full k6 suite green at full rate; K/pool/Postgres unchanged; D118. Opus subagent |
| 2026-12-18 | T47 | (this commit) | `20261218T1746-T47-markets-red-FAIL.txt`, `*-T47-markets-pass.txt`, `*-T47-api-markets-red-FAIL.txt`, `*-T47-api-markets-pass.txt`, `*-T47-labels-red-FAIL.txt`, `*-T47-bogota-red-FAIL.txt`, `*-T47-live-red-FAIL.txt`, `*-T47-live-pass.txt`, `*-T47-price-guard-red-FAIL.txt`, `*-T47-price-guard-pass.txt`, `*-T47-liability-markets-pass.txt`, `*-T47-test-all-pass.txt`, `*-T47-lint-pass.txt`, `*-T47-typecheck-pass.txt`, `*-T47-quality-pass.txt`, `*-T47-e2e-pass.txt`, `*-T47-smoke-prod-pass.txt`, `*-T47-crash-mid-batch-pass.txt`, `*-T47-k6-reserve-1000rps*-FAIL.txt`, `*-T47-baseline-1686015-reserve-1000rps.md` | 55 markets per match, one pure settlement function each (D130); catalogue with Colombian leagues and Bogota kickoffs, live clock and score with conditional repricing (D131); server price guard on reserve (D132). **k6 reserve-1000rps misses its thresholds at full rate on this machine and the parent commit 1686015 misses them the same way** (reserve p99 ~440 ms, 1.9% 5xx, reconciliation clean, 30% rate passes): not caused by T47. T15 crash test passes. Tests of i18n keys and the HTTP catalogue route were written with the code (no separate red run) |
| 2026-12-19 | T45 F1 | (this commit) | `20261219T0341-T45-F1-demo-reset-baseline-red-FAIL.txt`, `*-T45-F1-demo-reset-baseline-pass.txt`, `*-T45-F1-demo-reset-db-pass.txt`, `*-T45-F1-lint-pass.txt` | D151: the hourly reset restores the baseline limits under the active K (8 on the deploy) and keeps a higher event cap; diagram 1 and README corrected. Single files, typecheck and lint only (no stack, k6, chaos, full suites) |
| 2026-12-19 | T83 | (this commit) | `20261219T0606-T83-probe-pairs-red-FAIL.txt`, `*-T83-probe-pairs-pass.txt`, `*-T83-full-pass.txt` |
| 2026-12-19 | T85 | (this commit) | `*-T85-stream-per-session-red-FAIL.txt`, `*-T85-dockerignore-red-FAIL.txt`, `*-T85-full-pass.txt` | D156: S6 (5 streams per session) and S8 (`.dockerignore` at any depth) fixed; S3, S4 accepted; S7 proposed to the supervisor (auth core). |
| 2026-12-19 | T87 | (this commit) | `*-T87-purge-red-FAIL.txt`, `*-T87-purge-pass.txt`, `*-T87-full-pass.txt` | D157: the hourly demo job purges sessions and revoked player tokens expired for over a day (S7); not in any request path |
| 2026-12-19 | T95 | (this commit) | `*-T95-cold-start-before-pass.txt`, `*-T95-cold-start-pool-warm-pass.txt`, `*-T95-hot-official-fresh-FAIL.txt`, `*-T95-hot-official-expiring-FAIL.txt`, `*-T95-full-*` | D158: `dropped_iterations` not reliably met (cold first second; abandoned holds expiring under load); no service or k6 change; README known limits |
| 2026-12-19 | T97 | (this commit) | `*-T97-single-expirer-red-FAIL.txt`, `*-T97-pause-red-FAIL.txt`, `*-T97-single-expirer-pass.txt`, `*-T97-expiring-before3-*`, `*-T97-expiring-after*`, `*-T97-crash-mid-batch-*` | D159: one expirer at a time with a 20 ms pause; during expiry p99 748 -> 163-212 ms, holds released up to 120 s after TTL |
| 2026-12-19 | T99 | (this commit) | `*-T99-drain-shutdown-red-FAIL.txt`, `*-T99-drain-shutdown-pass.txt`, `*-T99-expiring-before-FAIL.txt`, `*-T99-expiring-after-pass.txt`, `*-T99-drain-rate*`, `*-T99-typecheck-lint-pass.txt`, `*-T99-full-test-pass.txt`, `*-T99-quality-pass.txt`, `*-T99-crash-mid-batch-pass.txt` | D160: backlog drained run after run, shutdown stops it; latest release 125 -> 39 s after TTL, about 490 holds/s under load and 820 idle |
| 2026-12-19 | T101 | (this commit) | `*-T101-closed-message-red-FAIL.txt`, `*-T101-tests-pass.txt`, `*-T101-full-pass.txt`, `*-T101-quality-pass.txt` | `EVENT_CLOSED` text (en/es/pt) says this account already settled the match, not that it finished |
| 2026-12-19 | T107 | (this commit) | `*-T107-schedule-red-FAIL.txt`, `*-T107-api-schedule-red-FAIL.txt`, `*-T107-api-tests-pass.txt`, `*-T107-rest-tests-pass.txt`, `*-T107-bench-list-pass.txt`, `*-T107-quality-pass.txt` | 10 matches in play: 240 slots, a kickoff every 3 min, 12 h cycle (D161). Open bets keep their instance (`prelive_bets`). Deploy together with T108 |
| 2026-12-19 | T108 | (this commit) | `*-T108-goals-red-FAIL.txt`, `*-T108-list-yields-red-FAIL.txt`, `*-T108-api-tests-pass.txt`, `*-T108-rest-tests-pass.txt`, `*-T108-crash-mid-batch-pass.txt`, `*-T108-smoke-prod-pass.txt`, `*-T108-list-latency-pass.txt`, `*-T108-quality-pass.txt` | About 4 goals a match, no price above its worth, open bets keep the old model; the list yields between matches |
| 2026-12-19 | T109 | (this commit) | `*-T109-settled-bets-red-FAIL.txt`, `*-T109-settled-bets-pass.txt`, `*-T109-deploy-trap-red-FAIL.txt`, `*-T109-deploy-trap-pass.txt`, `*-T109-full-static-pass.txt`, `*-T109-full-tests-pass.txt`, `*-T109-quality-pass.txt` | Review NO-GO fixed: finished bets are marked too (same outcome and 200 on retry); a failed deploy restarts the old api only on an unchanged schema (D162); D161 viewer estimate corrected |
| 2026-12-19 | T110 | (this commit) | `*-T110-deploy-migrate-first-red-FAIL.txt`, `*-T110-deploy-migrate-first-pass.txt`, `*-T110-real-failed-migration-pass.txt`, `*-T110-full-static-pass.txt`, `*-T110-full-tests-idle-pass.txt`, `*-T110-quality-pass.txt`, `*-T110-smoke-prod-pass.txt` | The deploy migrates before `up`, so a failed migration leaves the old API containers to start again (D163). `*-T110-full-tests-FAIL.txt`: the UTF-8 repo scan timed out (5 s) while other builds and tests ran |
| 2026-12-19 | T112 | (this commit) | `*-T112-utf8-slow-red-FAIL.txt`, `*-T112-utf8-bad-file-red-FAIL.txt`, `*-T112-utf8-pass-pass.txt`, `*-T112-full-static-pass.txt`, `*-T112-full-tests-alone-pass.txt` | Schedule figures in specs and docs match D161-D163; the UTF-8 scan reads in parallel (4.9 s to 0.9-1.5 s). `*-T112-full-tests-FAIL.txt`: two API demo tests timed out (5 s) on a busy machine, 2.6-2.9 s when run alone |
| 2026-12-19 | T113 | (this commit) | `*-T113-timings-before-pass.txt`, `*-T113-pricing-before-pass.txt`, `*-T113-pricing-after-pass.txt`, `*-T113-timings-after-pass.txt`, `*-T113-full-static-pass.txt`, `*-T113-full-tests-pass.txt` | Live pricing 35 to 26 ms per simulation with identical prices; `fixtures`, `t47b-generator` (now 1.3-1.4 s) and the hung-expirer test have their own timeout; `expiry-batches` no longer waits real pauses |
| 2026-12-19 | T114 | (this commit) | `*-T114-docs-tests-pass.txt` | Brief audit, docs only (no red step): `docs/self-check.md` row per requirement, stale statements fixed; code and config gaps reported to the supervisor |
| 2026-12-20 | T138 | (this commit) | `*-T138-unit-*`, `*-T138-low-rate-trial-pass.txt` | `loadtest/stalls.ts`: every-second samples of PostgreSQL, the Docker VM, containers and API pools next to k6, with a report of the slow seconds. Read only; tried at 50 req/s only, full-rate runs are the supervisor's |
| 2026-12-20 | T164 | (this commit) | `*-T164-closed-market-red-FAIL.txt`, `*-T164-closed-selection-red-FAIL.txt`, `*-T164-closed-market-pass.txt`, `*-T164-closed-selection-pass.txt`, `*-T164-full-*` | Live odds floor 1.05 (D182): ops script publishes it as an audited rule-set version; reserve refuses a live side under it with `ODDS_OUT_OF_RANGE`; demo selections get `closed: true` |
| 2026-12-20 | T166 | (this commit) | `*-T166-deploy-ops-red-FAIL.txt`, `*-T166-deploy-ops-pass.txt`, `*-T166-full-*` | deploy.sh runs the idempotent ops list (`apps/api/db/ops/idempotent.list`, `run-ops.sh`) between migrate and `up`; stops the deploy on failure; verified twice against dev Postgres, operator-raised floor kept |

| 2026-12-20 | T173 | (this commit) | `*-T173-warmup-log-keepalive-red-FAIL.txt`, `*-T173-warmup-log-keepalive-pass.txt`, `*-T173-full-*`, `*-T173-quality-*` | Replica warm-up before listen, idle connections kept, request log without headers, Caddy upstream keep-alive (D185); load not measured |

## Loop log - lane B
| Date | Task | Commit | Evidence | Note |
|---|---|---|---|---|
| 2026-12-20 | T136 | (this commit) | `*-T136-slip-combo-red-FAIL.txt`, `*-T136-web-unit-pass.txt`, `*-T136-slip-e2e-pass.txt`, `*-T136-web-e2e-pass.txt`, `*-T136-lint-pass.txt`, `*-T136-quality-gate-pass.txt`, `*-T136-full-pass.txt`, `T136-screens/` | Accumulator of up to 3 matches, one per match (CA-13, CA-14, D949). FAIL runs kept: lint and react-doctor findings, an e2e locator, a login 429 in the e2e helper. Decision-detail test written after its change |
| 2026-12-20 | T168 | (this commit) | `*-T168-unit-red-FAIL.txt`, `*-T168-console-e2e-red-FAIL.txt`, `*-T168-console-e2e-pass.txt`, `*-T168-full-pass.txt`, `*-T168-build-pass.txt`, `*-T168-e2e-pass.txt`, `*-T168-check-quality-pass.txt` | An anonymous `GET /api/player/me` answers 200 `{ "authenticated": false }`, so a visitor sees no console error (D952). Full-run FAILs kept: lint and format findings in `check-links.ts` and `deployed-check.spec.ts` from earlier tasks, and one old 401 mock |
| 2026-12-20 | T170 | (this commit) | `*-T170-deployed-check-pass.txt`, `*-T170-deployed-check-loaded-FAIL.txt`, `*-T170-deployed-check-login-gate-pass.txt`, `*-T170-deployed-check-final-pass.txt`, `*-T170-full5-pass.txt` | Deployed check repeated on e6ff429: no console error and no failed request on visitor page loads in en, es, pt. The T167 "odds fill the slip" step was wrong (a visitor is sent to log in). Full-run FAILs kept: lint on the spec |
| 2026-12-20 | T141 | (this commit) | `*-T141-history-teams-red-FAIL.txt`, `*-T141-history-teams-green-pass.txt`, `*-T141-slip-history-e2e-pass.txt`, `*-T141-quality-gate-pass.txt`, `*-T141-full-pass.txt` | READMEs and self-check describe the accumulator; history legs show team names (D950) |
| 2026-12-20 | T142 | (this commit) | `*-T142-finish-late-bet-red-FAIL.txt`, `*-T142-retry-naive-match-red-FAIL.txt`, `*-T142-web-checks-pass.txt`, `*-T142-slip-e2e-final-pass.txt`, `*-T142-quality-gate-pass.txt`, `*-T142-full-pass.txt` | "Finish" removes only the bets whose tickets it sent; BFF tests for a retried accumulator and live and locked second legs (tests of existing behaviour) |
| 2026-12-19 | T131 | (this commit) | `docs/review-t127.md` | Review of 7f79a94 (D168): GO; five low or info findings, no code changed, nothing run |
| 2026-12-20 | T132 (B) | (this commit) | `docs/review-t129.md` | Review of 9f79a12 (D169): GO; two low and two info findings, no code changed, nothing run |
| 2026-12-18 | T20 | (this commit) | `*-T20-diagram1-pass.txt` | 8 diagrams, SVGs `01-system-1..8.svg`; first run FAIL kept (no Chromium for mermaid-cli, D900) |
| 2026-12-18 | T20a | (this commit) | `*-T20a-diagram1-pass.txt` | Late debit `200 ALREADY_APPLIED`, cancel-before-reserve `202 PARKED`; SVGs re-rendered. TDD exception (conventions/13): diagram/docs task, no red step. Done by me (Sonnet) directly, no haiku subagent: a 2-line edit |
| 2026-12-18 | T29 | (this commit) | `*-T29-diagram2-pass.txt`, `*-T29-diagram2-red-FAIL.txt` | AWS diagram + `docs/aws-cost.md` (us-east-1 ~$1,734/mo, sa-east-1 ~$2,720/mo). Opus subagent; no draw.io CLI (D901), SVG/PNG rendered from a Mermaid twin, `.drawio` not rendered. TDD for `scripts/check-diagram-exports.ts` (red first); diagram itself a docs exception |
| 2026-12-18 | T25 | (this commit) | `*-T25-simulator-pass.txt`, `*-T25-simulator-red-FAIL.txt`, `*-T25-chaos-naive-red-FAIL.txt`, `*-T25-full-pass.txt` | `apps/simulator` CLI + library, 6 profiles, chaos and match-end modes, summary, two-sided reconciliation, D905. 17 tests against an in-memory wallet and a virtual clock; chaos test fails against a non-idempotent wallet. Not verified against the real API (T05/T08) |
| 2026-12-18 | T21 | (this commit) | `*-T21-ui-pass.txt`, `*-T21-ui-red-FAIL.txt` | `packages/ui`: Button, Card, Badge, Pill, Input, Select, Dialog, Tabs, Table, Toaster (Sonner), RiskLevelBadge, Header+demo banner, Sidebar, MobileNav, LiveDot; `styles.css` maps tokens to Tailwind theme colors; CA-10 token test. Montserrat via next/font/local is wired in apps/web (T23). Sonnet, direct |
| 2026-12-18 | T22 | (this commit) | `*-T22-i18n-pass.txt`, `*-T22-i18n-red-FAIL.txt` | `packages/i18n`: en/es/pt messages for every contract code, key-parity and contract-coverage tests, ICU plurals, Intl money/odds/date helpers; market/selection keys fixed in D902 (lane A demo API must emit them). Sonnet, direct |
| 2026-12-18 | T23 | (this commit) | `*-T23-web-green-pass.txt`, `*-T23-web-red-FAIL.txt`, `*-T23-build-pass.txt` | `apps/web` shell: layout with demo banner, sidebar, mobile nav, locale switcher (cookie), QueryProvider, Zustand store, server-side typed API client, BFF route handlers (provider key and operator cookie stay server-side), `proxy.ts` with nonce CSP and `/backoffice` guard, operator login with demo accounts, no-literals test (CA-1); `next build` passes. D903. Sonnet, direct |
| 2026-12-18 | T24 | (this commit) | `*-T24-player-front-pass.txt`, `*-T24-logic-red-FAIL.txt`, `*-T24-page-red-FAIL.txt`, `*-T24-full-pass.txt` | Player front: match board with translated markets/odds, Zustand bet slip (max 3, one pick per market, payout via contract money helpers), player picker, place bet = reserve then debit only if ACCEPTED, localized rejection with unchanged balance, Finish match settles open bets (WON/LOST), balance via React Query invalidated after each mutation. D904. Sonnet, direct |
| 2026-12-18 | T26 | (this commit) | `*-T26-backoffice-ui-pass.txt`, `*-T26-{players,rules,decisions,overview}-red-FAIL.txt`, `*-T26-full-pass.txt` | Back office UI against the contract through the BFF: overview with SSE, players table and detail with override dialog, decisions with filters and explanation drawer, rules form from the RuleSet schema with required reason, field errors and stale handling, history with diffs; viewer sees no edit controls. Tests use mocked responses validated by the contract zod schemas (`test/backoffice/mock-api.ts`); real API (T12) plugs in with no UI change |
| 2026-12-18 | T27 | (this commit) | `*-T27-sim-control-pass.txt`, `*-T27-sim-control-red-FAIL.txt`, `*-T27-sim-panel-red-FAIL.txt`, `*-T27-full-pass.txt` | Simulator control on the overview: operator-only start/stop, caps (200 rps, 120 s, 200 players), one run at a time, progress over SSE, result with reconciliation verdict; runs server-side through the simulator library (D907). Handlers tested with plain Requests, panel with mocked fetch |
| 2026-12-18 | T27a | (this commit) | `*-T27a-web-image-red-FAIL.txt`, `*-T27a-web-image-pass.txt`, `*-T27a-full-pass.txt` | Web production image (standalone, non-root); builds, serves `/` 200 and `/api/simulation` 401; simulator bundled, undici traced (D908) |
| 2026-12-18 | T27b | (this commit) | `*-T27b-web-image-pass.txt`, `*-T27b-full-pass.txt`, `*-T27b-sim-web-red-pass.txt` (did not reproduce), main FAIL `*-T05-merged-main-FAIL.txt` | Simulator and web tests use the `source` condition for `contracts`; web image builds `contracts` first; `/` 200, `/api/simulation` 401 |
| 2026-12-18 | T08 | (this commit) | `*-T08-demo-pass.txt`, `*-T08-demo-red-FAIL.txt`, `*-T08-full-pass.txt` | Demo endpoints: seeded stateless matches with D902 keys, per-selection results (D904), idempotent demo players and wallets (D108) |
| 2026-12-18 | T24a | (this commit) | `*-T24a-real-api-pass.txt`, `*-T24a-real-api-red-FAIL.txt`, `*-T24a-utf8-red-FAIL.txt`, `*-T24a-utf8-green-pass.txt`, `*-T24a-full-pass.txt` | Real-API integration (`apps/web/test/real-api`): API built like the image and started as a process on a throwaway database; simulator chaos run over HTTP ends with zero client and server reconciliation mismatches; player front reserve -> debit -> finish -> settle and a rejected bet through the real BFF handlers. Found and fixed a simulator bug: `createHttpTransport` used `undici.request(path, {dispatcher})` (Invalid URL, every call HTTP 0) instead of `pool.request`. Also the UTF-8 repo test. D909. Sonnet, direct |
| 2026-12-18 | T16 | (this commit) | `*-T16-k6-stub-red-FAIL.txt`, `*-T16-k6-low-rate-pass.txt`, `*-T16-full-pass.txt` | k6 suite (4 scenarios, TS, image by digest) + `run.ts` with reconciliation after each run; red against a slow 500 stub; green at 5% scale and 400 req/s on one local API (reserve p99 47 ms). Full-rate run pending T14 (D910) |
| 2026-12-18 | T11 | (this commit) | `*-T11-*-naive-red-FAIL.txt` (4 scenarios), `*-T11-concurrency-lane-pass.txt`, `*-T11-full-pass.txt` | Concurrency suite: 200 reserves of one player, event liability cap (K=1 and 4), multi-event lock order, retry storm; each proven against a naive variant and ends with assertReconciled. Reconciliation reports cap breaches via stored totals only (D113). Opus subagent |
| 2026-12-18 | T28 | (this commit) | `*-T28-e2e-pass.txt`, `*-T28-full-pass.txt`, red: `*-T28-e2e-red-FAIL.txt`, `*-T28-client-ip-red-FAIL.txt`, `*-T28-client-bundle-red-FAIL.txt`, `*-T28-e2e-run3-FAIL.txt` | 16 Playwright tests against the real API + production web build (CA-2..CA-6, CA-9; smoke in en/es/pt; keyboard-only and axe on 6 pages). Found and fixed: overview page crashed on hydration (simulator package in the client bundle) and muted text below AA contrast; BFF forwards X-Forwarded-For. D911 |
| 2026-12-18 | T19 | (this commit) | `*-T19-prod-compose-red-FAIL.txt`, `*-T19-prod-compose-pass.txt`, `*-T19-web-image-pass.txt`, `*-T19-full-pass.txt` | Production compose (D912): 3 api + 2 web + Caddy (sticky simulator route, /metrics 404, trusted proxies) + Postgres 17 + backups + 2 cloudflared (profile `tunnel`), deploy script, web image build fix + guard |
| 2026-12-18 | T13 | (this commit) | `*-T13-observability-red-FAIL.txt`, `*-T13-observability-pass.txt`, `*-T13-full-pass.txt` | /metrics, decision log line, load shedding, trusted proxies (D112), per-route body limits (D910), graceful SIGTERM, reconciliation breach counting (D113); D114 |
| 2026-12-18 | T14 | (this commit) | `*-T14-smoke-red-FAIL.txt`, `*-T14-smoke-pass.txt`, `*-T14-k6-low-rate-pass.txt`, `*-T14-full-pass.txt` | Multi-replica stack: Postgres 17 tuned, 3 API replicas, Caddy (health checks, idempotent retries, /metrics hidden), TRUSTED_PROXIES, init one-shot, smoke 24 checks; k6 suite passes on it at low rate; D115 |
| 2026-12-18 | T15 | (this commit) | `20261218T1113-T15-crash-mid-batch-red-FAIL.txt`, `20261218T1115-T15-crash-mid-batch-pass.txt`, `*-T15-harness-pass.txt`, `*-T15-crash-mid-batch.md`, `*-T15-full-pass.txt` | 20,000 settles in 58 s (30% before the debit), all API replicas then Postgres SIGKILLed mid-batch, 2,467 unanswered + 1,734 checkpoint calls re-sent with the same keys: nothing lost or duplicated (0 of 4,000 wallets off, payouts 41,535.30 exact, API reconciliation clean). Naive settle (no claim, no terminal guard): 613 double payouts that the API reconciliation alone does not see; D116. Opus subagent |
| 2026-12-18 | T15a | (this commit) | `20261218T1126-T15a-db-down-red-FAIL.txt`, `20261218T1127-T15a-db-down-pass.txt`, `*-T15a-full-pass.txt` | Database unreachable answers 503 OVERLOADED + Retry-After on reserve/debit/settle/cancel (was 500); typed error for no cached rule set; pool connect timeout 5 s; D117 |
| 2026-12-18 | T16a | (this commit) | `20261218T1230-T16a-settle-plan-red-FAIL.txt`, `20261218T1230-T16a-settle-plan-pass.txt`, `*-T16a-full-pass.txt` | settle-storm prepares floor(rate*s/60)+1 bets: k6 fires one extra arrival at t=0; pure `settle-plan.ts` unit-tested. |
| 2026-12-18 | T40b | (this commit) | `20261218T1328-T40b-bff-red-FAIL.txt`, `20261218T1351-T40b-bff-pass.txt`, `*-T40b-full-pass.txt`, `*-T40b-e2e-pass.txt` | H1 signed per-visitor player session (D913), server-side payout/results, per-IP limits; L1 cross-site check on non-GET; L3 token 0400; Caddy `request_buffers` on prod API proxy (D119) + smoke check |
| 2026-12-18 | T40a | (this commit) | `*-T40a-*-red-FAIL.txt`, `*-T40a-app-role-pass.txt`, `*-T40a-login-limit-pg-pass.txt`, `*-T40a-demo-reset-pass.txt`, `*-T40a-demo-secret-pass.txt`, `*-T40a-stack-smoke-pass.txt`, `*-T40a-full-pass.txt` | Review fixes, API side: long-odds 500 -> REJECTED, dead-lettered key 409, risk update retry, no liability decrease with K>1, missing tests (D120-D123); limited DB role (D124), login limiter in Postgres (D125), hourly demo reset (D126), HMAC demo outcomes and DEMO_SESSION_SECRET (D127) |
| 2026-12-18 | T41b | (this commit) | `20261218T1606-T41b-api-bets-red-FAIL.txt`, `20261218T1607-T41b-contracts-api-bets-pass.txt`, `20261218T1608-T41b-bff-red-FAIL.txt`, `*-T41b-bff-pass.txt`, `*-T41b-ui-pass.txt`, `*-T41b-e2e-pass.txt`, `*-T41b-react-doctor-FAIL.txt`, `*-T41b-full-pass.txt` | Web exception (owner): gannar-style player header (balance pill, account menu, flag locale menu, drawer), back office account menu, sign out = new demo player, `GET /v1/demo/players/{id}/bets`, favicon set, responsible gaming page (D128). API/BFF red-first; component tests written after the code (UI exception, axe in e2e caught two issues). react-doctor: 17 findings, all pre-existing (baseline), none in new files. |
| 2026-12-18 | T41a | (this commit) | `20261218T1604-T41a-host-routing-red-FAIL.txt`, `*-T41a-host-routing-pass.txt`, `*-T41a-proxy-pass.txt`, `*-T41a-full-pass.txt`, `*-T41a-smoke-prod-pass.txt`, `*-T41a-react-doctor-FAIL.txt` | Two hostnames (D914): app proxy + Caddy by Host, 404 for the other host's routes, env-driven (unset = one host). smoke-prod checks both hosts through the real Caddy; smoke-public `--backoffice-url`. First smoke-prod run FAIL kept (check too strict). react-doctor: same 17 pre-existing findings, none in new code (scope=changed cannot resolve the base inside the container) |
| 2026-12-18 | T41d | (this commit) | `20261218T1621-T41d-nestjs-doctor-baseline-FAIL.txt`, `20261218T1634-T41d-service-layer-red-FAIL.txt`, `*-T41d-service-layer-pass.txt`, `*-T41d-quality-nest-pass.txt` (100/100), `*-T41d-storm-x10-pass.txt`, `*-T41d-api-full-pass.txt` | nestjs-doctor 89 -> 100 (D129); retry-storm unhandled rejection fixed. Root check fails outside lane A: apps/web make-icons.mjs (no-javascript test, prettier) and locale-switcher.tsx (prettier) from T41b |
| 2026-12-18 | T48 | (this commit) | `*-T48-model-red-FAIL.txt`, `*-T48-model-pass.txt`, `*-T48-match-by-id-red-FAIL.txt`, `*-T48-slip-one-match-red-FAIL.txt`, `*-T48-spinner-red-FAIL.txt`, `*-T48-ui-red-FAIL.txt`, `*-T48-ui-pass.txt`, `*-T48-full-pass.txt`, `*-T48-e2e-axe-FAIL.txt`, `*-T48-e2e-pass.txt`, `*-T48-quality-pass.txt`, `*-T48-smoke-prod-pass.txt`, `T48-screens/` | Sportsbook UI (D917): spinner, sports submenu, card, list, event page, slip panel / bottom sheet; BFF forwards `matchId`; side-menu test written with the change (no separate red run). Screens at 1440 and 390 |
| 2026-12-18 | T48a | (this commit) | `*-T48a-diagram1-render-pass.txt`, `*-T48a-diagram2-svg-pass.txt`, `*-T48a-diagram2-png-pass.txt`, `*-T48a-diagram2-check-pass.txt`, `*-T48a-aws-cost-pass.txt`, `*-T48a-full-pass.txt` | Diagram 1 (11 SVGs) and AWS diagram brought up to the deployed stack: two hostnames, host routing, player BFF, push gate. AWS: 2 CloudFront + 3 WAF ACLs + one ALB with host rules; cost +$9/month (us-east-1 $1,742.50, sa-east-1 $2,728.94). 6 diagram/code disagreements fixed (D918). `.drawio` hand-edited, not opened in draw.io |
| 2026-12-18 | T42b | (this commit) | `*-T42b-readme-full-FAIL.txt` (one 5 s timeout in the client-bundle test under load, unrelated), `*-T42b-readme-full-pass.txt` | README.md and README.es.md brought up to date with main (public URLs, public latency and smoke, sportsbook UI, quality gates, AWS cost and Colombia recommendation, 951 tests, limitations); 212 relative links resolve; prettier clean |
| 2026-12-18 | T48b | (this commit) | `*-T48b-list-red-FAIL.txt`, `*-T48b-list-pass.txt`, `*-T48b-full-pass.txt` (two earlier full runs hit 5 s timeouts under load: client-bundle, utf8-text-files), `*-T48b-e2e-pass.txt`, `*-T48b-quality-pass.txt`, `*-T48b-smoke-prod-pass.txt`, `T48b-screens/` | List page redone as rows, carousel and market columns (D919); merged lane A contract commits 132633b (live clock, countryCode) |
| 2026-12-18 | T48c | (this commit) | `*-T48c-list-red*-FAIL.txt`, `*-T48c-side-menu-red-FAIL.txt`, `*-T48c-side-menu-pass.txt`, `*-T48c-e2e-fixture-pass.txt`, `*-T48c-full-pass.txt`, `*-T48c-e2e-pass.txt`, `*-T48c-quality-pass.txt`, `*-T48c-smoke-prod-pass.txt`, `T48c-screens/` | List polish (wider carousel cards, Radix selects, double chevrons, eleven flags, persisted stars, ten-match Playwright fixture) and the owner side menu icons and item spec (D920); merged main 9b3ab09 |
| 2026-12-18 | T48d | (this commit) | `*-T48d-list-red-FAIL.txt`, `*-T48d-list-pass.txt`, `*-T48d-full-pass.txt`, `*-T48d-e2e-pass.txt`, `*-T48d-e2e-fixture-pass.txt`, `*-T48d-quality-pass.txt`, `*-T48d-smoke-prod-pass.txt`, `T48d-screens/` | 255 px carousel cards with full-width odds, Country - League, chevron-down expand link, 1H / 38:00 live clock, stat icons, slip column 300 px (D921) |
| 2026-12-18 | T48e | (this commit) | `*-T48e-list-red-FAIL.txt`, `*-T48e-list-pass.txt`, `*-T48e-full-pass.txt`, `*-T48e-e2e-pass.txt`, `*-T48e-quality-pass.txt`, `*-T48e-smoke-prod-pass.txt`, `T48e-screens/` | League whole in live rows (meta line wraps, D922); e2e: four whole cards at 1920 |
| 2026-12-18 | T53 | (this commit) | `*-T53-backoffice-red-FAIL.txt`, `*-T53-keys-pass.txt`, `*-T53-full-pass.txt`, `*-T53-e2e-pass.txt` (75 tests, back office style pass in en/es/pt), `*-T53-quality-pass.txt`, `*-T53-smoke-prod-pass.txt`, `T53-screens/` | Back office in GANNAR style: banner + wordmark header, branded login, tables scroll inside their panel, brand spinner, AA contrast fix for Blocked; axe on 7 pages x 2 sizes x 3 languages (D923) |
| 2026-12-18 | T55 | (this commit) | `*-T55-api-auth-red-FAIL.txt`, `*-T55-web-auth-red-FAIL.txt`, `*-T55-web-ui-red-FAIL.txt`, `*-T55-api-auth-green-pass.txt`, `*-T55-web-auth-green-pass.txt`, `*-T55-web-ui-green-pass.txt`, `*-T55-api-full-pass.txt`, `*-T55-full-pass.txt`, `*-T55-web-e2e-pass.txt`, `*-T55-quality-pass.txt`, `*-T55-smoke-prod-pass.txt` | D924: fixed demo accounts, JWT session with token_version, login UI, preview label, markets unavailable. Crash and k6: see the commit message (lane A's stack was up) |
| 2026-12-18 | T55a | (this commit) | `*-T55a-api-red-FAIL.txt`, `*-T55a-api-green-pass.txt`, `*-T55a-web-red-FAIL.txt`, `*-T55a-web-green-pass.txt`, `*-T55a-web-ui-red-FAIL.txt`, `*-T55a-web-ui-green-pass.txt`, `*-T55a-auth-check-latency-pass.txt` | D925: demo top-up, per-session logout, loud seed, own-bet smoke, revoked viewer, session-check cost (no cache) |
| 2026-12-18 | T55b | (this commit) | `*-T55b-api-green-FAIL.txt` (red), `*-T55b-api-full-pass.txt`, `*-T55b-web-full-pass.txt`, `*-T55b-smoke-prod-pass.txt` | D925 reworked: top-up as a ledger row (DEMO_TOPUP), anti-farming rule, revocation expiry floor, top-ups in the back office, migrations 3000/3100 |
| 2026-12-19 | T64 | (this commit) | `*-T64-api-red-FAIL.txt`, `*-T64-api-green-pass.txt`, `*-T64-web-red-FAIL.txt`, `*-T64-web-green-pass.txt`, `*-T64-operations-e2e-pass.txt` | D928: operations view from the decision log (rate, p50/p95/p99 per stage, rejections, slowest 10) |
| 2026-12-18 | T67 (B) | (this commit) | `*-T67b-live-green-pass.txt`, `*-T67b-clock-green-pass.txt`, `*-T67b-live-e2e-pass.txt` | D927: live refresh, ticking clock, odds flash, goal feed, lock, accept new odds, HT/FT; lane A part still open |
| 2026-12-18 | T53a | (this commit) | `*-T53a-red-FAIL.txt`, `*-T53a-green-pass.txt`, `*-T53a-web-e2e-pass.txt` | D926: per-row currency, limit labels, stacked tables, Radix selects, skip link, MAX_TABS 80 |
| 2026-12-18 | T47a | (this commit) | `*-T47a-review-api-red-FAIL.txt`, `*-T47a-review-red-FAIL.txt`, `*-T47a-bff-red-FAIL.txt`, `*-T47a-review-api-pass.txt`, `*-T47a-bff-pass.txt`, `*-T47a-full-pass.txt`, `*-T47a-quality-pass.txt`, `*-T47a-e2e-pass.txt`, `*-T47a-smoke-prod-pass.txt`, `*-T47a-crash-mid-batch-pass.txt`, `*-T47a-k6-reserve-30pct-pass.txt` | Review fixes C1, C2, H1, H2, M1-M4, lows (D134-D136). First e2e run caught that a settled match is now closed: the sportsbook spec settles its own card per locale |
| 2026-12-18 | T47b | (this commit) | `*-T47b-api-red-FAIL.txt`, `*-T47b-bff-red-FAIL.txt`, `*-T47b-api-green-pass.txt`, `*-T47b-bff-green-pass.txt`, `*-T47b-full-pass.txt`, `*-T47b-quality-pass.txt`, `*-T47b-e2e-FAIL.txt` (8 click timeouts after the first 12 specs, not reproduced), `*-T47b-e2e-pass.txt`, `*-T47b-smoke-prod-pass.txt`, `*-T47b-crash-mid-batch-pass.txt`, `*-T47b-k6-reserve-30pct-pass.txt` | N1-N4 (D137, D138): per-player timelines and closing, results bound to a bet, closing serialised by an advisory lock |
| 2026-12-18 | T47c | (this commit) | `*-T47c-api-red-FAIL.txt`, `*-T47c-bff-red-FAIL.txt`, `*-T47c-green-pass.txt`, `*-T47c-bff-green-pass.txt`, `*-T47c-bench-live-pass.txt`, `*-T47c-full-pass.txt`, `*-T47c-quality-pass.txt`, `*-T47c-e2e-pass.txt`, `*-T47c-smoke-prod-pass.txt`, `*-T47c-crash-mid-batch-pass.txt`, `*-T47c-k6-reserve-30pct-pass.txt` | D139-D141 |
| 2026-12-18 | T54 | (this commit) | `*-T54-hot-event-K1-FAIL.txt`, `*-T54-hot-event-K8-FAIL.txt`, `*-T54-hot-event-K8-300rps-pass.txt`, `*-T54-hot-event-K1-300rps-FAIL.txt`, `*-T54-spread-events-K1-300rps-pass.txt`, `*-T54-races-pass.txt`, `*-T54-key-reuse-mutation-red-FAIL.txt`, `*-T54-health-red-FAIL.txt`, `*-T54-full-pass.txt`, `*-T54-quality-pass.txt`, `*-T54-e2e-pass.txt`, `*-T54-smoke-prod-pass.txt`, `*-T54-crash-mid-batch-pass.txt`, `*-T54-k6-reserve-30pct-pass.txt` | D142: K = 1 collapses a hot event, K = 8 does not; owner script to shard; slow path not built; race tests; commit in /health |
| 2026-12-18 | T52a | (this commit) | `*-T52a-migration-guard-red-FAIL.txt`, `*-T52a-green-pass.txt`, `*-T52a-full-pass.txt` and the checks listed in the commit | D143: the currency migration no longer rewrites decisions; each decision shows its stored currency; no rollback to 18de93a after USD |
| 2026-12-18 | T66 | (this commit) | `*-T66-backoffice-role-red-FAIL.txt`, `*-T66-backoffice-role-order-green-pass.txt`, `*-T66-api-full-2-pass.txt`, `*-T66-quality-pass.txt`, `*-T66-smoke-prod-2-pass.txt`, `*-T66-crash-mid-batch-pass.txt`, `*-T66-k6-reserve-30pct-pass.txt`, `*-T66-e2e-FAIL.txt` (player-front specs: lane B markup, see commit) | D144: back office role `gannar_bo`, own pool; grants computed by `apply_backoffice_grants()`; migrations 2000 and 2999 |
| 2026-12-18 | T56 | (this commit) | `*-T56-outbox-red-FAIL.txt`, `*-T56-outbox-green-pass.txt`, `*-T56-api-full-2-pass.txt`, `*-T56-quality-pass.txt`, `*-T56-crash-mid-batch-pass.txt`, `*-T56-k6-reserve-30pct-rerun-pass.txt`, `*-T56-k6-reserve-30pct-FAIL.txt` (dropped_iterations only), `*-T56-same-player-burst-pass.txt` | D145: risk events as an outbox row in the money transaction, applied once inline or by the sweeper; crash test checks the counters |
| 2026-12-18 | T56a | (this commit) | `*-T56a-outbox-review-red-FAIL.txt`, `*-T56a-outbox-review-green-pass.txt`, `*-T56a-clock-green-pass.txt`, `*-T56a-api-full-3-pass.txt`, `*-T56a-quality-2-pass.txt`, `*-T56a-smoke-prod-2-pass.txt`, `*-T56a-crash-mid-batch-2-pass.txt`, `*-T56a-k6-reserve-30pct-pass.txt` | D145 amendment: swept events keep the time of the bet, poison rows go to dead letters, SKIP LOCKED claim, queue autovacuum, backlog metrics, guard test on the wrappers; demo.http N4 flake root-caused (live match, minute 90, no market) and pinned with explicit clocks. The load-shedding test caught a metrics scrape that queried the saturated pool (fixed with a cached background read). |
| 2026-12-18 | T62 (partial) | (this commit) | `*-T62-diagrams-red-FAIL.txt`, `*-T62-diagrams-green-pass.txt` | Diagrams 1 and 2 updated (login, per-player outcomes, closed events, shards, back-office role, risk outbox, operations view) with a consistency test; replica count and cost part waits for T58 |
| 2026-12-19 | T68 | (this commit) | `*-T68-web-red-FAIL.txt`, `*-T68-web-green-pass.txt`, `*-T68-typecheck-pass.txt`, `*-T68-lint-pass.txt`, `*-T68-test-repo-pass.txt`, `*-T68-test-web-pass.txt`, `*-T68-test-api-pass.txt`, `*-T68-quality-pass.txt`, `*-T68-smoke-prod-pass.txt`, `*-T68-e2e-2-pass.txt` | D929: gone or suspended pick shown in the slip, BFF rejects MARKET_SUSPENDED / ODDS_CHANGED; crash test and k6 left to the supervisor at merge |
| 2026-12-18 | T67 (lane A) | (this commit) | `*-T67-model-change-red-FAIL.txt` (the old-model tests failing after the schedule change), `*-T67-schedule-lifecycle-pass.txt`, `*-T67-demo-green-pass.txt`, `*-T67-api-full-pass.txt` and the checks of the commit | D146: 144-slot fixture schedule (16 leagues x 18 clubs, a club once per 3 days, a kickoff every 30 min), 30-minute accelerated clock with seconds (1H/HT/2H/FT/finished), per-player events feed, 8 s suspension after a goal or red card, finished matches never offered or listed; SQL twins and parity at the boundaries; contract and OpenAPI updated. Lane B: the live list, clock tick, odds flash, event feed, lock, accept-new-odds slip. |
| 2026-12-18 | T67 review fixes | (this commit) | `*-T67-review-h1-m1-red-FAIL.txt`, `*-T67-review-fixes-full-tests-FAIL.txt` (api 689/689; 18 web tests fail: lane B part of T67 pending), `*-T67-review-fixes-static-pass.txt` | H1: LM- bets open at the upgrade keep the 90-minute instance (`prefixture_bets`). M1: reserve records ODDS_CHANGED for a price from another match minute or over 5 s old in play. L1: clock-boundaries sweep restored (D146) |
| 2026-12-19 | T62 | (this commit) | `*-T62-cost-red-FAIL.txt`, `*-T62-cost-green-pass.txt`, `*-T62-cost-render-svg-pass.txt`, `*-T62-cost-render-png-pass.txt`, `*-T62-cost-full-*` | Diagram 2 carries the cost of the API replicas and of logs and metrics; ticked with 3 replicas (supervisor) while T58 stays open: if T58 changes the count, the consistency test fails until the diagrams follow |
| 2026-12-18 | T67 renumber | (this commit) | `*-T67-prod-upgrade-order-red-FAIL.txt`, `*-T67-renumber-targeted-pass.txt`, `*-T67-renumber-api-static-pass.txt` | Migrations moved above what production applied (4000, 4100); upgrade test replays the production set then the rest; main merged |
| 2026-12-18 | T58 (not met) | (this commit) | `*-T58-shed-default-red-FAIL.txt`, `*-T58-shed-default-green-pass.txt`, `*-T58-ab-kill-replica-*`, `*-T58-quiet-*`, `*-T58-warmwal-*` | D147: shed 300, chaos back to 1,000 req/s with `replica-down`; p99 < 300 ms and 0 errors do not hold in every run |
| 2026-12-19 | T40 (security review), T65 | (this commit) | `20261219T0303-T40-login-burst-red-FAIL.txt`, `20261219T0304-T40-login-burst-pass.txt`; T65 is docs only (no red step) | `docs/security-review.md`: no High, one Medium fixed (parallel login guesses, D149), Low ones listed; `docs/reviewer-guide.md`. Single test files, typecheck and targeted lint only (supervisor measuring on this machine) |
| 2026-12-19 | T59 (open) | (this commit) | `*-T59-latency-report-red-FAIL.txt`, `*-T59-latency-report-3-pass.txt` | D148: latency-public splits edge, tunnel and origin, 600 s, lists slow requests. No production run yet |
| 2026-12-19 | T42, T43, T44 | (this commit) | `*-T42-docs-format-pass.txt`, `*-T59-merge-typecheck-pass.txt`, `*-T59-merge-lint-pass.txt` | Docs only (no red step): `AI.md` short with the per-task log moved to `docs/ai-log.md`, video script with a Spanish line per scene, both READMEs brought up to date and saying what was not re-run. Video not rehearsed against the running product |
| 2026-12-19 | T75 (B), T79 | (this commit) | `*-T75-typecheck-pass.txt`, `*-T75-lint-pass.txt`, `*-T79-typecheck-pass.txt`, `*-T79-lint-pass.txt` | T75 ticked (README limits section, docs only). T79: README.md and README.es.md read end to end against spec 001: test counts and e2e count follow the last full run (1,434 tests, e2e 84), the public latency paragraph and the "not run" list follow T59/T61/T75 evidence, an Assumptions section added (CA-13) |
| 2026-12-19 | T88 | (this commit) | `*-T88-date-inputs-red-FAIL.txt`, `*-T88-date-inputs-pass.txt`, `*-T88-e2e-2-pass.txt`, `*-T88-web-all-FAIL.txt` (only the diagrams test of T86, compose service `backup` not drawn, not from this task), `*-T88-quality-pass.txt` | D938: Decisions date filters are localized text fields (dd/mm/yyyy in es and pt), ISO value unchanged, axe clean in 3 languages at 390 and 1280 |
| 2026-12-19 | T91 | (this commit) | `*-T91-full-*` | Docs only (no red step): T60 figures in both READMEs, evidence index, CA traceability and the T58/T60 entries. T60 stays open (`hot-event` dropped iterations) |
| 2026-12-19 | T92 | (this commit) | `*-T92-burst-*`, `*-T92-full-*` | Measurement only (no code change, no red step): `same-player-burst` p99 132-662 ms over 16 runs on current code, 149-403 ms over 7 runs on `f63a14c`; no regression, the 1,609.5 ms run not reproduced, cause not identified |
| 2026-12-19 | T93 | (this commit) | `*-T93-traffic-tool-red-FAIL.txt`, `*-T93-traffic-tool-real-api-pass.txt`, `*-T93-walkthrough-real-api-pass.txt`, `*-T93-full-*` | D939: `scripts/review-traffic.ts` (13 scenarios) and the provider API walkthrough; run against a throwaway local production stack, 13/13 PASS |
| 2026-12-19 | T94 (T65, T45 docs) | (this commit) | docs only, no run of its own | Reviewer documents closed: T65 ticked, self-check refreshed (estimate 80/100), evidence index, CA traceability and ai-log updated. T45 stays open (no full run on a final commit) |
| 2026-12-19 | T96 (B) | (this commit) | `*-T96-backoffice-url-host-red-FAIL.txt`, `*-T96-backoffice-url-host-pass.txt` | AI.md figures refreshed, T59 ticked, `BACKOFFICE_URL` for the k6 runner (D940). Vitest, typecheck and lint not run (no containers) |
| 2026-12-19 | T100 (B) | (this commit) | `*-T100-smooth-clock-red-FAIL.txt`, `*-T100-web-tests-pass.txt`, `*-T100-e2e-pass.txt`, `*-T100-full-test-pass.txt` | Live clock shows every match second on the browser's own clock, no step back on poll jitter (D941) |
| 2026-12-19 | T105 (B) | (this commit) | `*-T105-balance-menu-red-FAIL.txt`, `*-T105-web-pass.txt`, `*-T105-e2e-pass.txt`, `*-T105-full-pass.txt`, `*-T105-quality-pass.txt` | Header balance is the reference currency menu; Cashier runs the demo top-up (D943) |
| 2026-12-19 | T106 (B) | (this commit) | `*-T106-header-layout-red-FAIL.txt`, `*-T106-web-pass.txt`, `*-T106-e2e-pass.txt`, `*-T106-full-pass.txt`, `*-T106-quality-pass.txt` | Header, side menu and loading screen laid out like gannar.com; no live badge at full time (D944) |
| 2026-12-19 | T103 (B) | (this commit) | `*-T103-pointer-red-FAIL.txt`, `*-T103-pointer-pass-pass.txt`, `*-T103-e2e-pass.txt`, `*-T103-full-pass.txt`, `*-T103-quality-pass.txt` | Pointer and hover on everything clickable; icons that did nothing removed (D942) |
| 2026-12-19 | T102 (B) | (this commit) | `*-T102-side-menu-behaviour-red-FAIL.txt`, `*-T102-e2e-pass.txt`, `*-T102-full-pass.txt`, `*-T102-quality-pass.txt` | The side menu stays below the header like the bet slip and scrolls on its own (player front and back office) |
| 2026-12-19 | T111 (B) | (this commit) | `*-T111-banner-red-FAIL.txt`, `*-T111-featured-ft-red-FAIL.txt`, `*-T111-full-static-tests-pass.txt`, `*-T111-e2e-final-pass.txt`, `*-T111-quality-pass.txt`, `T111-screens/` | The web on ten live matches: banner 24 px at 390 px, no finished match featured, side-menu test waits for the first load (D945) |
| 2026-12-19 | T118 (B) | (this commit) | `*-T118-lows-red-FAIL.txt`, `*-T118-lows-pass-pass.txt`, `*-T118-tests-pass.txt`, `*-T118-static-pass.txt`, `*-T118-quality-pass.txt`, `*-T118-e2e-sportsbook-*.txt` | W1 and W2 of T116 closed; skip link to the bet slip (D946); diagram 1 names the single hold expirer (docs, no red step) |
| 2026-12-19 | T121 (B) | (this commit) | `*-T121-screens-dir-red-FAIL.txt`, `*-T121-e2e-full-FAIL.txt`, `*-T121-drawer-tables-red-FAIL.txt`, `*-T121-odds-money-red-FAIL.txt`, `*-T121-e2e-shard*-pass.txt`, `*-T121-merged-*`, `*-T121-quality-*`, `T121-screens/` | Full browser run before deploy (132 pass); decision drawer shows every column and odds without a currency sign; e2e screenshots go to an ignored folder unless `E2E_SAVE_SCREENS=1`; reviewer screens refreshed |
| 2026-12-19 | T130 (B) | (this commit) | `*-T130-report-target-red-FAIL.txt`, `*-T130-report-target-pass-pass.txt`, `*-T130-lint-runner-*` | The k6 note says what the run hit (from `docker ps`) and limits "does not prove" to it; literal prompts in `AI.md`. Unit tests, typecheck and lint only (lane A measuring) |
| 2026-12-20 | T144 | (this commit) | `*-T144-lint-*.txt`, `*-T144-test-*.txt` | Docs only (no red step): T143 figures and their limits in both READMEs (results summary at the top), `AI.md`, self-check, CA traceability, reviewer guide, evidence index and video texts |
| 2026-12-20 | T148 | (this commit) | `*-T148-*` | Reserve no longer counts the decision history under the wallet lock (D179); migration 1766016011000, no load run |
| 2026-12-20 | T151 | (this commit) | `*-T151-lint-*.txt`, `*-T151-test-*.txt` | Docs only (no red step): documents moved to the T150 figures of the final code; 1,200 req/s stated as one pass and one failure, 1,500 req/s not re-run on it |
| 2026-12-20 | T154 | 11027cc | `*-T154-record-en-pass.txt`, `*-T154-record-es-pass.txt`, `*-T154-lint-typecheck-pass.txt` | Silent draft of the video recorded on a local stack in EN and ES (no red step: recording script, not product code) |
| 2026-12-20 | T163 | (this commit) | `*-T163-lint-typecheck-pass.txt`, `*-T163-lint-pass.txt`, `*-T163-web-test-pass.txt`, `*-T163-web-build-pass.txt` | Docs and comments that pointed to files the public copy removes now say so; web tests that read `design/gannar/icons` skip when the folder is absent, and the e2e side-by-side sheets are skipped when the gannar.com screenshot is absent (568 web tests run here, none skipped) |
| 2026-12-20 | T164b | (this commit) | `*-T164b-red-FAIL.txt`, `*-T164b-green-pass.txt`, `*-T164b-full-pass.txt` | Demo reset keeps a `minOdds.live` above the baseline's, so the T164 floor survives it; mixed-accumulator test added (D182) |
| 2026-12-20 | T164c | (this commit) | `*-T164c-floor-cap-red-FAIL.txt`, `*-T164c-floor-cap-green-pass.txt`, `*-T164c-full-*` | Demo reset keeps the live floor only up to the policy 1.05 (`LIVE_ODDS_POLICY_FLOOR`), so a visitor's 500.00 is undone; odds compared with `parseOdds`; runbook numbering fixed (D182) |
| 2026-12-20 | T164d | (this commit) | `*-T164d-unit-red2-FAIL.txt`, `*-T164d-verify-ops-red-FAIL.txt`, `*-T164d-unit-green-pass.txt`, `*-T164d-verify-ops-green-pass.txt`, `*-T164d-full3-pass.txt` | An unparseable live floor no longer aborts the demo reset; SQL literals pinned to `LIVE_ODDS_POLICY_FLOOR`; the ops script writes live = base when base is higher (D182) |
| 2026-12-20 | T171 | (this commit) | `*-T171-web-red-FAIL.txt`, `*-T171-i18n-red-FAIL.txt`, `*-T171-full-pass.txt`, `*-T171-build-pass.txt`, `*-T171-e2e-pass.txt` | UI findings of T170: Live count, es/pt wording, empty tables, decision explanation, pt banner, closed markets (D953). The banner check is e2e only (visual, no red step) |
| 2026-12-20 | T158a | (this commit) | documents only, `scripts/check-links.ts` 0 broken (no run saved) | READMEs, brief table, self-check proof column and AI.md updated with the deployed-server evidence and its limits |
| 2026-12-21 | T179.1 | (this commit) | `*-T179-zod-jitless-red-FAIL.txt`, `*-T179-lighthouse-baseline-local-pass.txt`, `*-T179-lighthouse-1-zod-pass.txt` | Runner `scripts/lighthouse.ts`; zod `jitless` on the client: best practices 96 -> 100 on the player pages, performance unchanged (mobile 79/75/77/97, desktop 99/99/100/100) |
| 2026-12-21 | T179.2 | (this commit) | `*-T179-lighthouse-2-deferred-*.txt` | Match list rendered through `useDeferredValue` (time-sliced): mobile `/live` 75 -> 87, `/` 79 -> 80, TBT 570 -> 420 ms. No red step: no behaviour change, existing tests. FAIL run: path conversion of Git Bash |
| 2026-12-21 | T179.3 | (this commit) | `*-T179-lighthouse-3-one-zod-pass.txt` | Web build reads `contracts` from source (ESM): one tree-shaken `zod`, `/login` JavaScript about 97 KB smaller (gzip); mobile `/login` 77 -> 85, LCP 4.1 -> 3.4 s, TBT 429 -> 318 ms. No red step: build config |
| 2026-12-21 | T179.4 | (this commit) | `*-T179-i18n-weight-red-FAIL.txt`, `*-T179-i18n-weight-pass.txt`, `*-T179-lighthouse-4-messages-pass.txt` | The three catalogues no longer travel in the client JavaScript (`i18n` messages in their own module, `sideEffects: false`), about 18 KB less (gzip); mobile `/login` 85 -> 86, LCP 3.4 -> 3.2 s |
| 2026-12-21 | T179.5 | (this commit) | `*-T179-lighthouse-5-inline-css-pass.txt` | `experimental.inlineCss` (the CSP already allows inline styles): no render-blocking request; mobile `/login` 86 -> 89, LCP 3.2 -> 2.9 s. No red step: build config |
| 2026-12-21 | T179.6 | (this commit) | `*-T179-lighthouse-6-home-pass.txt`, `*-T179-lighthouse-7-all-pass.txt`, `*-T179-lighthouse-8-suspense-pass.txt` | Reverted: Suspense boundaries to split hydration, mobile `/` 87 -> 87 |
| 2026-12-21 | T179.7 | (this commit) | `*-T179-ui-weight-*.txt`, `*-T179-lighthouse-9-ui-barrel-pass.txt`, `*-T179-lighthouse-10-control-pass.txt` | Reverted: `sideEffects` on `ui` (about 9 KB less, gzip), mobile `/login` 88 -> 88. The drop on `/` in run 9 (77) is the demo feed: the control build scores 80 too when a league title is the LCP element |
| 2026-12-21 | T179.8 | (this commit) | `*-T179-lighthouse-11-polyfills-pass.txt` | Reverted: stub for Next's polyfills (clears the legacy JavaScript audit), mobile `/login` 88 -> 88. Third iteration without gain: the loop ends; final medians in `docs/lighthouse.md` |
| 2026-12-21 | T182 | (this commit) | `*-T182-*.txt` | Legacy polyfills gone (D955) and closed menus, selects and drawers loaded on demand (D956): JavaScript of `/` at start 295 -> 254 KB (gzip). No Lighthouse run |
| 2026-12-21 | T184 | (this commit) | `*-T184-*.txt` | Clean publish copy verified: no secret, 0 broken links, checks and both images pass. Open for the owner: brief (D019 against the docs) and the licences sentence, see `docs/publish-check.md` |
