# Implementation plan

Tasks in priority order. Each has criteria, a verification command (run through `scripts/evidence.mjs`), dependencies, folders and size (S = 1-2 files, M = 3-5, L = 5-8). Tick `[x]` only after verifying, in the same commit as the evidence file.

**This is the skeleton from the setup session.** The next step is to refine it in plan mode (Opus), starting with T00, before launching any loop.

## Architecture decisions to confirm in T00 (proposals)

| Decision | Proposal | Why |
|---|---|---|
| Monorepo | pnpm workspace: `apps/api`, `apps/web` (Next.js: player front + back office), `apps/simulator`, `packages/shared`, `packages/ui`, `loadtest/` | One repo, shared contracts and tokens |
| API | Fastify + TypeScript + zod, `pg` (no ORM on the hot path) | Throughput and control over transactions |
| Money core | PostgreSQL: wallet row lock + append-only ledger + unique idempotency keys + `CHECK balance >= 0` | Correct under N instances; DB is the arbiter |
| Durable results | Transactional inbox table (settle before debit parked, applied on precondition) | No loss on crash, exactly-once apply |
| Runtime rules | Versioned rule sets in Postgres, cached with short TTL + `LISTEN/NOTIFY` invalidation, audit table | Change limits without deploy |
| Deployment | Docker Compose with 2+ API replicas behind a proxy locally; public HTTPS on a platform chosen in T00 (decision D###); AWS architecture as diagram + cost estimate | "Survives an instance dying" |
| Load test | k6 scenarios: 1,000 rps, same-player burst, retry storm, 20,000 settles/min, kill-instance chaos | Proves each guarantee |

## Phase 0 - Foundations
- [ ] **T00: Spec and architecture** - `brainstorming` in plan mode; write `specs/002-risk-model.md` (signals, levels, thresholds, reject reasons, rationale), `specs/003-wallet-api.md` (operations, formats, state machine, idempotency), `specs/004-ui.md`. Choose the deploy platform. Threat model in `docs/threat-model.md`. Verify: owner reads the specs. Dep.: none · `specs/`, `docs/`
- [ ] **T01: Monorepo scaffold** - pnpm workspace, TS strict configs, ESLint/Prettier, vitest, docker compose (Postgres + 2 API replicas + proxy), `/health`, `/ready`, structured logging. Verify: `scripts\pnpm.cmd -r typecheck lint test`. Dep.: T00
- [ ] **T02: Database schema and migrations** - wallets, ledger, bets, bet_events inbox, decisions, rule_sets, rule_audit, exposure counters, constraints. Verify: integration tests on constraints. Dep.: T01
- [ ] **T03: i18n and design tokens** - `packages/ui` with GANNAR tokens (fetch from the public site), i18n en/es/pt with missing-key test. Dep.: T01

## Phase 1 - Money core (25 pts + disqualifying)
- [ ] **T04: reserve** (risk-gated, atomic with the wallet lock) · **T05: debit** · **T06: settle** (+ out-of-order inbox) · **T07: cancel** · **T08: idempotency and replay semantics** · **T09: reconciliation job and query**
- [ ] **T10: concurrency tests** (same player same ms, N workers) · **T11: retry-storm and restart tests** · **T12: crash-mid-batch durability test (20,000 results)**

## Phase 2 - Risk engine (20 pts)
- [ ] **T13: signals and levels** (exposure vs balance, stake vs player average, velocity, win-rate/arbitrage patterns, live-bet share, odds concentration, event liability) · **T14: reject rules and reason codes** · **T15: runtime rule sets, versioning, audit, hot reload** · **T16: decision explanations API**

## Phase 3 - Apps
- [ ] **T17: simulator** (players, profiles incl. risky/abusive, bursts, retries, out-of-order results) · **T18: player front** (match, odds, bet slip, balance, locale switch) · **T19: back office** (players, level, signals, requests analysed, decisions, rules editor, change history) · **T20: Playwright e2e**

## Phase 4 - Performance and resilience (15 pts)
- [ ] **T21: k6 suite and p99 < 300 ms at 1,000 rps** · **T22: chaos run: kill and restart instances under load** · **T23: tuning from measured bottlenecks (stage timings)**

## Phase 5 - Deployment and deliverables (15 pts + rest)
- [ ] **T24: public HTTPS deployment, 2+ instances** · **T25: diagram 1 (components, bet journey, failures)** · **T26: diagram 2 (AWS production, justified)** · **T27: README (run, rules, decisions, assumptions, AWS monthly cost, what is missing)** · **T28: `AI.md` final pass** · **T29: demo video script and recording checklist** · **T30: final review** (`code-review`, `security-review`, full evidence run, rubric self-score)

## Final deliverables checklist
- [ ] Public HTTPS URL (front + back office) · [ ] Public repo with history · [ ] Two diagrams · [ ] README · [ ] Load test + results · [ ] AI.md · [ ] Video <= 5 min · [ ] Review traffic cannot break: no duplicate charge, no negative balance, no broken rule

## Loop log
| Date | Task | Commit | Evidence | Note |
|---|---|---|---|---|
| 2026-12-17 | setup | - | - | Base created: conventions, loop, skills, scripts, skeleton plan |
