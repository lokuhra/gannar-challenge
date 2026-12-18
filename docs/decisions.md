# Decisions

Every decision numbered, with reason and discarded alternatives. Autonomous loops add theirs here.

Format:

```
## Dxxx - short title (YYYY-MM-DD, Txx)
**Context:** what was missing or ambiguous.
**Decision:** what was chosen.
**Alternatives discarded:** which and why.
**How to revert:** what would change.
```

---

## D001 - Repository language is English; UI via i18n en/es/pt (2026-12-17, setup)
**Context:** owner asked for no Spanish word in code or comments, and i18n in English, Portuguese and Spanish.
**Decision:** everything in the repo is English (also docs, specs, commits). Spanish and Portuguese only in locale files. Rule lives in `conventions/01-language-and-i18n.md`.
**Alternatives discarded:** Spanish docs/commits as in the base method (conflicts with the owner's request).
**How to revert:** edit conventions/01 and translate the docs.

## D002 - Method copied from another-project, adapted to Node/TypeScript (2026-12-17, setup)
**Context:** owner wants the same Ralph-loop method, with every test saved.
**Decision:** `CLAUDE.md` + `conventions/`, `PROMPT.md`, `loop-task` skill, `IMPLEMENTATION_PLAN.md`, `opusplan`, JS toolchain only in a container, plus `scripts/evidence.ts` which saves every counted test run under `docs/test-evidence/`.
**Alternatives discarded:** copying the Rust tooling (not used here).
**How to revert:** n/a.

## D003 - Skills added (2026-12-17, setup)
**Decision:** installed `fastify-best-practices` (mcollina), `vercel-react-best-practices` (vercel-labs), `k6-load-testing` (sickn33), `aws-architecture-diagram` (awslabs), pinned in `skills-lock.json`; content scanned for suspicious instructions. Playwright skill install did not complete; Playwright is driven directly (it is in the dev container).
**Alternatives discarded:** installing every search hit (unvetted authors).

## D004 - Deploy on BOSGAME behind Cloudflare Tunnel (2026-12-17, T00, owner)
**Context:** public HTTPS URL that survives an instance dying and a restart under review traffic.
**Decision:** owner's BOSGAME E5 server, docker compose with 3 API replicas, 2 web replicas, Caddy load balancer with health checks, 2 `cloudflared` replicas, PostgreSQL 17. Same pattern as another-project. AWS is proposed only as diagram 2 with a cost estimate.
**Alternatives discarded:** Fly.io (cost, less control), AWS ECS + RDS (cost and setup time for 3 days).
**How to revert:** the compose and images are portable to any Docker host or ECS.

## D005 - Bilingual README (2026-12-17, T00, owner)
**Decision:** `README.md` in English and `README.es.md` in Spanish, kept in sync. The only Spanish files besides the `es` locale (conventions/01).

## D006 - Stack: NestJS (Fastify adapter), Next.js, Tailwind v4, shadcn/Radix, lucide-react, TanStack Query, Zustand (2026-12-17, T00, owner)
**Context:** owner fixed the stack; it also matches what gannar.com runs and the job description.
**Decision:** as in `conventions/11-stack.md`. NestJS runs on Fastify (not Express) for throughput; zod schemas shared with the front instead of class-validator; `pg` + PL/pgSQL instead of an ORM on the hot path; next-intl for i18n; Vitest everywhere.
**Alternatives discarded:** Nest on Express (slower), TypeORM/Prisma on the hot path (less control over locks and round trips), class-validator (would duplicate the zod schemas the front uses).

## D007 - Money-critical steps in PL/pgSQL, scoring in TypeScript (2026-12-17, T00)
**Context:** p99 < 300 ms at 1,000 req/s with several instances and same-player bursts.
**Decision:** one PL/pgSQL function per provider operation does the atomic part in one round trip under the wallet row lock; TypeScript does validation, scoring and level computation. Details in specs 002 and 003.
**Alternatives discarded:** all in TypeScript inside a transaction (5-6 round trips with the lock held), all in SQL (scoring hard to test and change), Redis locks (second source of truth).
**How to revert:** move the function body into the repository as a transaction; tests stay the same.

## D008 - Settle before debit applies an implicit debit; unknown-bet events parked (2026-12-17, T00)
**Decision:** spec 003 "Out of order". A settle for a reserved bet charges and settles atomically; a late debit is a no-op replay. Events for unknown bets go to a durable inbox and are applied when the reserve arrives; cancel before reserve leaves a tombstone.
**Alternatives discarded:** rejecting early settles (loses results, breaks the guarantee), parking settles until debit arrives (bets can hang forever if the debit is lost).

## D009 - GANNAR branding with a demo banner; display font not redistributed (2026-12-17, T00)
**Context:** the brief asks for GANNAR's colors, typography and components; the repo and URL are public.
**Decision:** use the tokens, wordmark and Montserrat (OFL) from `design/gannar/`; always show "Technical challenge demo - simulated balances"; do not ship the commercial NewJuneHeavy font (display styles use Montserrat 800). Notices in `THIRD_PARTY_NOTICES.md`. The owner's raw scraping was deleted after its content moved to `design/gannar/` and `docs/design-tokens.md` (owner request, 2026-12-17).
**Alternatives discarded:** a generic look (loses rubric points), redistributing the display font (licence unknown).

## D010 - Event liability in 16 sharded counters (2026-12-17, T00)
**Decision:** spec 002. Avoids one hot row per match at 1,000 req/s; can reject slightly early near the cap, never late. K is a rule-set parameter so T13 can tune it from measurements.

## D011 - Two coding loops plus a supervisor session (2026-12-17, T00, owner)
**Decision:** this chat supervises (specs, contract, merges, reviews, deploy with OK, reports each ticket to the owner). Lane A (backend and all infrastructure, `.worktrees/loop-a`) and lane B (front, simulator, diagrams, `.worktrees/loop-b`) run Ralph loops in other chats; only the supervisor commits on `main`. Decision numbers: supervisor D001-D099, lane A D100-D899, lane B D900+.

## D012 - Additional skills (2026-12-17, T00)
**Decision:** installed and reviewed `shadcn` (shadcn-ui), `nestjs-best-practices` (kadajett), `tanstack-query-best-practices` (deckardger), `zustand-state-management` (mindrally), `tailwind-v4-shadcn` (secondsky); pinned in `skills-lock.json`.

## D013 - The supervisor controls the loops and their models (2026-12-17, T00, owner)
**Context:** owner wants this session to manage the coding agents entirely, including which model each one uses, and to be notified of every finished task.
**Decision:** `conventions/12-models-and-orchestration.md`. Both lanes run in their own worktree so each has its own `settings.local.json` model without touching the supervisor's `opusplan`. The plan has a *Model per task* table; a loop delegates a task to one subagent when the task's model differs from its session model. Policy: opus for money, idempotency, concurrency, durability, risk engine, auth and tuning; sonnet for the rest; haiku only for mechanical work.
**Alternatives discarded:** one model for everything (wastes Opus on UI work or risks Sonnet on disqualifying code); lane A in the main tree (would share the supervisor's index and settings).

## D014 - The supervisor drives the loops by message instead of two Ralph loops (2026-12-17, T00)
**Context:** the owner opened the two agent sessions in the repo root. The Ralph plugin keeps its state in `.claude/ralph-loop.local.md` of the session's folder, so two loops in one folder would overwrite each other.
**Decision:** the supervisor runs the loop: one task per `SendMessage`, the agent works only inside its worktree (absolute paths, `git -C`), replies when done or blocked; the supervisor verifies the evidence, merges, reports to the owner and sends the next task. Cap: 3 attempts per task, then re-plan.
**Alternatives discarded:** reopening the agents inside the worktree folders (the owner prefers the sessions already open); one Ralph loop plus one manual agent (inconsistent control).
**How to revert:** open each agent in its worktree folder and launch `/ralph-loop:ralph-loop "Follow PROMPT.md. Your lane is A." --max-iterations 20`.

## D900 - mermaid-cli renders with the container's Playwright Chromium (2026-12-18, T20, lane B)
**Context:** `pnpm dlx @mermaid-js/mermaid-cli` looks for its own puppeteer Chromium, which the dev container does not have; the first T20 run failed (`*-T20-diagram1-FAIL.txt`, kept).
**Decision:** `docs/diagrams/puppeteer-config.json` points puppeteer at `/ms-playwright/chromium-1255/chrome-linux64/chrome` (already in the image) with `--no-sandbox`, passed with `-p`. A markdown input produces one SVG per Mermaid block (`01-system-1.svg` ... `-8.svg`), not a single `01-system.svg`.
**Alternatives discarded:** downloading puppeteer's own Chromium on every run (slow, uncached); rendering on the host (forbidden by `conventions/09`). **Revert:** if the image's Playwright version changes, update the path in the config.

## D015 - TDD with saved red runs (2026-12-17, owner)
**Decision:** `conventions/13-tdd.md`. Every CA is developed red -> green -> refactor, and the failing run is saved with `scripts/evidence.ts` (`<name>-red`) before the passing one, so the evidence history proves test-first. Concurrency, idempotency and crash tests must be shown to fail against a naive implementation once. The supervisor checks the red files before merging.
**Alternatives discarded:** "write tests first" as advice only (not verifiable by reviewers).

## D016 - Changes from an external review of the plan (2026-12-17, owner)
**Context:** the owner had another model review the plan.
**Decision:**
- Event liability: strict by construction. K = 1 (one row per event) by default; if sharded, each shard cap is `floor(cap / K)` (the earlier `ceil` could exceed the cap by up to K-1 cents, a disqualifying rule breach). Multi-event bets lock rows in ascending `event_id`. New CA-3/CA-3b (spec 002). Replaces the K = 16 default of D010.
- A parked settle/debit whose reserve is later rejected is dead-lettered and never pays (spec 003 CA-7b).
- Back office login shows demo credentials and one-click role buttons (spec 004).
- BOSGAME isolation (own compose project, networks, volumes, tunnel; other stacks untouched) and Cloudflare without WAF/bot/rate-limit on the review hostnames; README reports p99 local vs public (spec 005).
- T29 verification checks the exported diagram files instead of a CLI version.
**Kept against the review's suggestion:** three locales and the bilingual README stay (owner requirement); operator auth stays (rule tampering is a threat in the model), made reviewer-friendly instead of removed.

## D101 - Payout rounding: exact product, one half-up rounding to the cent (2026-12-18, T02, lane A)
**Context:** `PAYOUT_MISMATCH` (spec 002) compares the declared `potentialPayout` with stake x product(odds) and tolerates 1 cent. The result must be reproducible in TypeScript and in PL/pgSQL, with no floats.
**Decision:** `packages/contracts/src/money.ts` (`expectedPayout`) keeps money as `bigint` cents and odds as `bigint` hundredths, multiplies everything exactly (`stake x o1 x ... x on` over `100^n`) and rounds **once**, half up, at the end: `(2*num + den) / (2*den)` with integer division. No rounding between selections. `isPayoutMismatch` is true when `|declared - expected| > 1` cent. Property tests compare it with an independent remainder-based reference and check the 1-cent / 2-cent boundaries. A test guards that the helpers contain no `parseFloat`, `Number(`, `toFixed` or `Math.`.
**Alternatives discarded:** rounding after each selection (accumulates up to n/2 cents of error and differs from providers that multiply once); banker's rounding (surprising for money shown to players, no benefit with a 1-cent tolerance); floats (forbidden by `conventions/03`). The SQL implementation (T04) must use the same formula on `numeric`/`bigint`.

## D102 - Database schema choices (2026-12-18, T03, lane A)
**Context:** T03 builds the schema every money and risk task relies on; specs 002/003 and D016 fix the invariants, not every column.
**Decision:**
- Money is `bigint` cents behind a `money_minor` domain (0 .. 99,999,999,999,999, the contract's 12 integer digits); wallet invariants are named CHECKs (`balance >= 0`, `held >= 0`, `held <= balance`, `exposure >= 0`). `wallets.opening_balance` keeps reconciliation exact: `balance = opening_balance + sum(balance_delta)`, `held = sum(held_delta)`.
- `wallets.exposure` holds the player's open net liability, so `PLAYER_EXPOSURE_LIMIT` is checked under the same wallet lock without scanning bets.
- `ledger`: one CHECK per entry kind fixes the sign of each delta (HOLD/RELEASE move only `held`, DEBIT moves both by the same amount, PAYOUT/REFUND only credit `balance`); UPDATE, DELETE and TRUNCATE raise. Every entry references its bet.
- `bets.net_liability` is a stored generated column (`potential_payout - stake`) and `bets.liability_shard` records the shard used, so a release subtracts exactly what the reserve added. `payout <= potential_payout` is a CHECK (backstop for `PAYOUT_EXCEEDS_POTENTIAL`).
- `operations`: primary key `(operation, reserve_id)`, SHA-256 payload hash. The response may be filled after the insert in the same transaction (insert-first is what serialises concurrent duplicates) but a trigger makes it write-once and freezes key and hash; DELETE is rejected.
- Rule sets are fully immutable rows; **the active one is the highest version** (`active_rule_set` view), so "exactly one active" holds by construction and concurrent publishers collide on the primary key (-> `RULESET_STALE`). Discarded: an `is_active` flag (needs a mutable row and a partial unique index).
- `decisions`, `rule_audit`, `player_level_history` are append-only; decision reason codes use a `reason_code` enum and a CHECK ties "no reasons" to ACCEPTED.
- `dead_letter_reason` = `RESERVE_REJECTED`, `INBOX_EXPIRED`. Sessions store only the SHA-256 of the token. Operator password hashes come from env (`OPERATOR_*_PASSWORD_HASH`, must be argon2id), seeded by `db/cli.ts seed-operators`; a DB CHECK rejects anything that is not argon2id.
- Rule set v1 is seeded by a migration with the spec 002 defaults (`eventLiabilityShards: 1`) and its audit row.
- API image: production dependencies now come from `pnpm install --frozen-lockfile --prod` instead of `pnpm deploy --legacy`, which re-resolved versions without the lockfile and broke once the API gained a workspace dependency; the image ships `db/migrations`.

## D103 - Reserve: split of checks, level scaling, lock order and timings (2026-12-18, T04, lane A)
**Context:** T04 builds `wallet_reserve` and `POST /v1/wallet/reserve`; specs 002/003 fix the rules but leave some edges open.
**Decision:**
- **Where each check runs.** TypeScript runs the checks that need no state (TOO_MANY_SELECTIONS, ODDS_OUT_OF_RANGE, PAYOUT_MISMATCH, DUPLICATE_SELECTION) with the cached rule set and passes their reason codes and limit checks to `wallet_reserve`, which adds the stateful ones under the wallet lock (UNKNOWN_PLAYER, ALREADY_CANCELLED, CURRENCY_MISMATCH, INSUFFICIENT_FUNDS, STAKE_BELOW_MIN, PLAYER_BLOCKED, STAKE_ABOVE_MAX, PAYOUT_ABOVE_MAX, PLAYER_EXPOSURE_LIMIT, VELOCITY_LIMIT, EVENT_LIABILITY_LIMIT) and writes the decision either way. The function reads the limits of the rule-set version the API used (passed in), so a publication mid-request can never mix versions. A declared payout below the stake is a PAYOUT_MISMATCH even inside the 1-cent tolerance (it would be a negative liability).
- **Level multiplier** scales the money caps (max stake, max payout, player exposure, event liability) and the velocity cap, rounded down (`floor`, exact `numeric`); it never scales minimums or structural limits (min stake, odds range, selection count), because scaling a minimum down would loosen it. BLOCKED rejects with PLAYER_BLOCKED and skips the scaled checks. Effective level = `coalesce(override_level, level)`, read under the wallet lock; no `player_risk` row = LOW.
- **Event liability** is touched only when every other check passed (counters are shared by all players, so a bet rejected anyway never locks them). The bet's shard rows are created if missing, locked `ORDER BY event_id FOR UPDATE`, checked against `floor(scaled cap / K)`, then updated with a conditional `UPDATE ... WHERE used + x <= cap` as a backstop. Distinct events only: two markets of one event charge it once.
- **Lock order** for every money function (T05 must follow it): operations key -> wallet row -> event_liability rows in ascending `event_id`. `player_risk` is read, not locked.
- **Velocity** counts the player's decisions (accepted or rejected, this one included) of the last 10 s; consistent because every decision of a player is written under its wallet lock.
- **Idempotency in T04:** insert-first on `(RESERVE, reserveId)` with `ON CONFLICT DO NOTHING`; a duplicate waits for the first transaction, then gets the stored response (`idempotentReplay: true`) or `409 IDEMPOTENCY_CONFLICT` when the SHA-256 of the canonical JSON (keys sorted) differs. T06 extends the tests (restart, other operations).
- **Stage timings** stored in the append-only decision: `parseMs` (Fastify `reply.elapsedTime` at handler entry: parse, auth, validation), `riskMs` (rule set + pure checks), `dbMs` (time inside `wallet_reserve`, server clock), `totalMs` = their sum. The network round trip after the insert cannot be in an immutable row; the end-to-end latency belongs to the metrics (T13).
- **HTTP:** `X-Provider-Key` compared with `timingSafeEqual` over the SHA-256 of both keys (equal length, no length leak); without `PROVIDER_API_KEY` every provider call is 401 (deny by default) and production refuses to start. Body limit 64 KiB. `X-Request-Id` (safe charset, max 64) or a UUID is the request id, echoed in a header and in every error body. Business rejections are 200 REJECTED; 400 only for contract violations.
- Spec 002 CA-7 is tested in `apps/api/test/wallet/decision-explanation.test.ts` (runs with the T04 verification command); the spec path was updated.
**Alternatives discarded:** evaluating every check in SQL (the pure ones are easier to test in TS and need no lock); a savepoint per event to undo partial liability updates (lock-check-update needs no subtransaction); scaling min stake by level (loosens the rule); updating the decision after the response for end-to-end timings (decisions are append-only).

## D901 - Diagram 2: draw.io source kept, exports rendered from a Mermaid twin; AWS design choices (2026-12-17, T29, lane B)
**Context:** T29 asks for a draw.io diagram with AWS icons exported to PNG/SVG. The draw.io CLI is not installed on the host nor in the dev container (`docs/test-evidence/*-T29-drawio-cli-probe-FAIL.txt`), and installing desktop apps on the host is out of scope (`conventions/09`).
**Decision:** `docs/diagrams/02-aws-production.drawio` (official AWS4 icons, steps, legend) is the editable source; `02-aws-production.svg`/`.png` are rendered from the Mermaid twin `02-aws-production.mmd` with the same mermaid-cli setup as diagram 1 (D900). Design choices in the diagram: the provider API goes to the ALB directly with a regional WAF (no CloudFront hop or per-request CDN fee); VPC interface endpoints instead of NAT gateways; no ElastiCache (would be a second source of truth for money, D007) and no SQS (the durable inbox lives in PostgreSQL in the same transaction as the ledger, D008); event liability one row per event (K = 1). Cost in `docs/aws-cost.md`, recomputed by `docs/diagrams/02-aws-cost.ts` from the public price list.
**Alternatives discarded:** exporting the draw.io file through app.diagrams.net in a browser (manual, not reproducible); hand-drawn SVG (drifts from the source).
**Revert:** with draw.io desktop installed, `drawio -x -f svg -e -b 10 -o docs/diagrams/02-aws-production.svg docs/diagrams/02-aws-production.drawio` (and `-f png`) replaces the Mermaid exports.

## D017 - Token budget: fresh session per task, sonnet lane sessions, lighter supervision (2026-12-17, owner)
**Context:** long agent sessions resend their whole history on every step; agent 1 ran its whole session on opus; account switches log the agents out.
**Decision:** `conventions/12` "Token budget". The supervisor opens every task in a fresh lane session with `scripts/launch-agent.ts` (closes the lane's previous window); both lane sessions run on sonnet and delegate opus tasks to one opus subagent; agents run the full workspace check before reporting; the supervisor reviews evidence and diffs instead of transcripts and merges every two tasks of a lane; `scripts/watch-agents.ts` detects "Not logged in" and the agent is relaunched fresh.
**Alternatives discarded:** `--continue` on every relaunch (reloads the whole old conversation); lowering task models (quality of the money core depends on them).

## D902 - i18n: stable market and selection keys, locale cookie, Intl helpers (2026-12-18, T22, lane B)
**Context:** the contract leaves `DemoMatch.markets[].market` and `selections[].label` as free strings ("stable key, translated by the UI") and lists no values.
**Decision:** `packages/i18n` fixes the keys the UI translates: markets `match_winner`, `double_chance`, `draw_no_bet`, `total_goals`, `both_teams_to_score`; selections `home`, `draw`, `away`, `home_or_draw`, `home_or_away`, `draw_or_away`, `over`, `under`, `yes`, `no`. The demo API (lane A, T08) must emit exactly these. Message groups for every contract enum are tested against `packages/contracts` (no missing and no stale keys). Locale cookie name `gannar-locale`. Money and odds go to `Intl.NumberFormat` as decimal strings (no float path); dates use `Intl.DateTimeFormat` with an optional time zone.
**Alternatives discarded:** translating the raw API labels (not stable); a hand-written formatter (forbidden by `conventions/01`).

## D903 - apps/web shell: BFF layout, proxy guard, demo accounts, PostCSS in TypeScript (2026-12-18, T23, lane B)
**Context:** T23 needs the web shell before the API's operator endpoints (T12) and demo endpoints (T08) exist.
**Decision:** (1) BFF route handlers under `app/api`: `/api/backoffice/*` -> `/v1/backoffice/*` with only the operator `__Host-bo_session` cookie; `/api/demo/*` -> `/v1/demo/*` and `/api/wallet/{reserve,debit,settle,cancel}` -> `/v1/wallet/*` with `X-Provider-Key` added server-side from `PROVIDER_API_KEY`; path segments are restricted to `[A-Za-z0-9_-]`; response headers are whitelisted; the API being down answers 502. Server settings `API_BASE_URL` and `PROVIDER_API_KEY` have no `NEXT_PUBLIC_` prefix. (2) Next 16 `proxy.ts` sets a per-request CSP nonce (`script-src 'self' 'nonce-…' 'strict-dynamic'`, no `unsafe-inline`; `unsafe-eval` only in development), the baseline security headers, and redirects `/backoffice/*` without a session cookie to `/backoffice/login` (presence only; authorization is the API's). `style-src` keeps `unsafe-inline` because Radix and sonner write inline style attributes. (3) Demo accounts shown on the login page are `operator`/`operator-demo` and `viewer`/`viewer-demo`; lane A must seed them in T12. (4) Route groups `(play)` and `backoffice/(console)` hold the shell; the login page lives outside it. (5) PostCSS config is `apps/web/postcss.config.ts` (Next 16 reads it, verified by `next build`), so no `.mjs` exception is needed. (6) The plan's verification line `pnpm --filter web --filter ui --filter i18n typecheck lint test` is not valid pnpm usage (one script per call); the real run chains the three scripts per package.
**Alternatives discarded:** a single generic proxy that forwards any path (would expose wallet writes to the browser without an allowlist); verifying the session with `/me` inside the proxy (adds an API call to every page view; deferred to T26 data fetches answering 401).

## D904 - Player front: flow, settle mapping, open bets in the client (2026-12-18, T24, lane B)
**Context:** spec 004 CA-2/CA-3 leave the bet flow details to the front.
**Decision:** (1) Place bet = `reserve`; only on `ACCEPTED` a `debit` with the same `reserveId` (`B-<uuid>`) and `amount = stake`; a rejection shows `reason.<CODE>` and the balance the API returned (unchanged). (2) The payout declared in the reserve is `expectedPayout` of `contracts` (single rounding, D101); the slip's total odds is display only. (3) The slip keeps one pick per market of the event; a fourth selection is refused with a message. (4) "Finish match" calls `POST /v1/demo/matches/{id}/results` and settles each open bet of this browser session: WON with its declared payout when every selection is a winning outcome (`market` + `selectionId` + `isWinning`), else LOST with `0.00`. Open bets are client state (session only); the API remains the source of truth for balances, so every mutation invalidates the wallet query. (5) One match per page load, never refetched.
**Alternatives discarded:** reading open bets from the API (no such endpoint in the frozen contract); settling by market-level winner only (needs the outcome shape to be per market, less general).

## D905 - Simulator: plan from the seed, virtual clock, two-sided reconciliation (2026-12-18, T25, lane B)
**Context:** spec 004 asks for a seeded simulator whose traffic is identical per seed, with chaos (duplicates, resends, settle before debit), a match-end mode and a final reconciliation; the real API (T05/T08) is not merged here.
**Decision:** (1) `buildPlan(config)` derives everything from the seed (players, stakes, selections, odds, results, timing, resends); nothing depends on API answers or wall-clock time, so the same seed gives the same request sequence. Events and markets are synthetic (`SIM-E001`..., market and selection keys of D902); results are decided by the plan, not by `/v1/demo/matches/{id}/results`. (2) Profiles: casual small stakes, high_roller 100-400, sharp wins 85%, bot bursts of 4-8 bets 5-40 ms apart, prober stakes `cap - 0.01` (70%) or just under it, chaser doubles the stake after a loss (capped just under the cap). (3) Chaos is per operation: `duplicate` (two concurrent sends), `after_delay` (resend after 2 s, not awaited), `after_response`; `settleBeforeDebit` sends the settle first and the debit after it (expects `ALREADY_APPLIED`). (4) Match-end: `results` bets are placed during the warm-up (`durationMs`) and all settles are spread evenly over `windowMs` (default 20,000 in 60 s). (5) Reconciliation has two sides: the server's `GET /v1/backoffice/reconciliation` (needs operator credentials) and a client check that every wallet equals `baseline - charged stakes + payouts`, with `held = 0.00`; players with a failed or unfinished request are skipped, not failed. `ok` needs both. (6) Everything runs against an injected `Transport` and `Clock`; tests use an in-memory wallet and a virtual clock, so 20,000 results in 60 s run in about 5 s. The undici transport sends `X-Provider-Key` only to `/v1/wallet` and `/v1/demo`. (7) CLI caps: rate 5000/s, duration 3600 s, players 5000, results 100,000 (the same caps T27 reuses). (8) tsconfig uses `Bundler` resolution and ES2024 (`Map.groupBy`); the lockfile changed only by adding `apps/simulator` (undici, tsx).
**Alternatives discarded:** reading matches and results from the demo API (non-deterministic, couples the seed to server state); real timers in tests (slow, flaky percentiles); comparing only the server reconciliation (hides a wallet that the server itself computes wrongly).

## D906 - Back office UI: typed BFF client, role from /auth/me, mocked contract-validated tests (2026-12-18, T26, lane B)
**Context:** T26 runs before lane A's back office API (T12) exists; the UI must not change when it lands.
**Decision:** (1) `features/backoffice/backoffice-api.ts` parses every response with the schemas of `packages/contracts` and raises `BackofficeApiError` (status, code, field details). (2) Edit controls (rules form, level override) render only when `GET /auth/me` answers role `operator`; while loading or on error the UI is read-only (deny by default); the API still enforces 403. (3) The rules form is generated from the flattened `RuleSet` (one control per leaf), validated client-side with `RuleSetSchema`; API 400 `details[].path` (with or without `rules.` prefix) map to the same field paths; 409 `RULESET_STALE` shows a banner and reload remounts the form with the current version. (4) Overview: one fetch plus SSE (`overview` and `decision` events, each parsed with its schema, malformed ones dropped) and a 5 s poll as fallback. (5) Filters and level choices use native `<select>` (labelled, keyboard friendly) instead of Radix Select. (6) Tests answer `fetch` through `test/backoffice/mock-api.ts`, which parses each body with `bodyRegistry` before serving it, so a fixture that drifts from the contract fails.
**Alternatives discarded:** waiting for T12 (blocks the lane); hand-written untyped mocks (hide drift); hiding controls by role cached in a cookie (the API's answer is the source of truth); websockets (SSE is in the contract).

## D907 - Simulator control: server-side in the web app, caps, operator only (2026-12-18, T27, lane B)
**Context:** the frozen contract has no endpoint to start a simulation, and `contracts/` and `apps/api` are not lane B's.
**Decision:** (1) The run executes inside the Next server through the `simulator` library (workspace dependency, `undici` external), using the provider key that never leaves the server. Routes: `GET/POST/DELETE /api/simulation` and `GET /api/simulation/stream` (SSE), logic in `features/simulation/handlers.ts` (plain `Request`/`Response`, testable). (2) Authorization: the handler asks the API `GET /v1/backoffice/auth/me` with the session cookie; no session is 401, role other than `operator` is 403 for start and stop (viewers may read status). The UI hides the panel for non-operators; the server is the real gate. (3) Caps in `limits.ts` (strict zod schema, unknown keys refused so the browser cannot choose a base URL or a seed): 200 requests/s, 120 s, 200 players, weights 0-100 with at least one above zero; the CLI keeps its higher caps. Steady mode only. (4) One run at a time per Node process (`SimulationManager`, kept on `globalThis`): a second start is 409 with the contract code `INVALID_STATE` (no new error code, the contract is frozen). Stop aborts the run; the reconciliation still runs and the final state is `stopped`. (5) Errors use the contract `Error` body; a failed run exposes only `SIMULATION_FAILED`, never the internal message. (6) No operator credentials reach the simulator, so the run reports the client-side wallet check; the API reconciliation stays visible in the overview figure. (7) With several web replicas the run lives in the replica that received the start, and a status or stream request routed to another replica shows idle; documented limit, fine for the demo (D004 uses sticky behaviour only through retries). 
**Alternatives discarded:** a new contract endpoint and a runner in the API (frozen contract, other lane, and load generated by the system under test); child process per run (more moving parts, no gain); WebSocket (SSE is already the pattern); sending the full report to the browser (only the summary figures are needed).

## D908 - Web production image: standalone output, own dockerignore, bundled simulator (2026-12-18, T27a, lane B)
**Decision:** `apps/web/Dockerfile` (context = repo root) builds with `pnpm install --frozen-lockfile --filter web...` and `next build` (output `standalone`), then runs `node server.js` as the non-root `node` user with a `/` healthcheck; env `API_BASE_URL` and `PROVIDER_API_KEY` are required at run time. The workspace packages (`contracts`, `i18n`, `ui`, `simulator`) are TypeScript sources compiled by Next (`transpilePackages`), so they are bundled in the server build and need no separate copy; `undici` (server external) is carried by the standalone trace, which is why the simulator control works in the image. The root `.dockerignore` excludes `design/`, but the web build imports `design/gannar` (tokens.css, fonts), so `apps/web/Dockerfile.dockerignore` (BuildKit uses it instead of the root one for this Dockerfile) re-includes it minus `reference/`. `apps/web/scripts/check-image.ts` builds, runs and checks `/` (200), `/api/simulation` (401) and the user.
**Discarded:** editing the root `.dockerignore` (outside the lane's folders); copying `apps/simulator` into the runtime image by hand (already bundled).
## D104 - `contracts` is built to CommonJS `dist` and resolved by export condition (2026-12-18, T04a, lane A)
**Context:** the compiled API (CommonJS, `node dist/main.js`) could not load `contracts`: extensionless TS source, `devDependency`, absent from the `--prod` image.
**Decision:** `contracts` builds to `dist` with `tsc` (`tsconfig.build.json`); `exports` maps `source` and `types` to `src/index.ts` and `default` to `dist/index.js`. Vitest configs of `api` and `i18n` set the `source` condition, so tests and typecheck need no build. `contracts` is a `dependency` of `apps/api`; the Dockerfile builds it, installs prod deps with `--filter api...` (so zod of `contracts` is present) and copies `dist` plus `package.json`. `scripts/verify-api-image.ts` builds the image, applies migrations in a throwaway database of the dev Postgres, runs the image and checks `/ready` and one reserve.
**Alternatives discarded:** bundling the API with esbuild (new toolchain, blocked on the host); pointing `main` at `dist` only (typecheck and tests would need a prior build); ESM output (API is CommonJS).

## D105 - Debit, settle, cancel: refusals roll back, parked events, expiry (2026-12-18, T05, lane A)
**Context:** T05 builds `wallet_debit`, `wallet_settle`, `wallet_cancel`, the inbox drain and the expiry job; spec 003 fixes the money model and the out-of-order rules but leaves several edges open.
**Decision:**
- **Refusals change nothing.** A refused operation RAISEs with SQLSTATE `GW` + HTTP status (`GW409`, `GW422`) and the contract error code as message; the API maps it to the contract Error. The whole call rolls back, the idempotency key included, so CA-9 holds literally (no operation row, no money) and a corrected request with the same key can still apply (a 422 must not lock a settle out forever). A replay of a refused call is evaluated again and, terminal states being final, refused again. Parking and applying always commit and store their response (write-once) for replays.
- **Codes.** `PAYOUT_EXCEEDS_POTENTIAL` 422 (WON payout above the bet's potential payout; less is allowed). 409 `INVALID_STATE` for: a terminal state (CANCELLED, SETTLED), a debit amount different from the stake, a `playerId` that does not own the bet, a debit after a VOID that was never charged, and any operation on a reserve that was decided REJECTED (no bet will ever exist, so nothing is parked). 409 `RESERVE_EXPIRED` for debit, settle and cancel on an EXPIRED bet or on a RESERVED bet past `expires_at` even before the job ran, so the answer does not depend on job timing. 400 `VALIDATION_FAILED` for LOST/VOID with a payout other than 0.00 (contract violation, checked by the zod pipe); the SQL still never pays a LOST or VOID.
- **Money per transition** (spec 003 table): debit `DEBIT`; settle WON/LOST on a RESERVED bet posts the implicit `DEBIT` first, then `PAYOUT` when WON and payout > 0; VOID = cancel (`RELEASE` before a charge, `REFUND` after). Every closing transition (settle, cancel, expiry) removes the bet's `net_liability` from `wallets.exposure` and from its event-liability shard rows. Each ledger row is posted together with the same wallet deltas in one helper (`post_ledger`), so reconciliation holds by construction. A late debit after an implicit debit is `200 ALREADY_APPLIED` and moves nothing.
- **Lock order** (extends D103): operations key -> wallet row (of the request's `playerId`) -> bet row -> event_liability rows in ascending `(event_id, shard)`. The expiry job claims bet and wallet rows with `FOR UPDATE OF b, w SKIP LOCKED` (it never waits on a row an operation holds, so it cannot close a cycle), then locks the event rows of the whole batch in ascending order before changing any.
- **Inbox.** Parking and draining both run under the wallet lock, so a parked event and its reserve are serialised. `wallet_reserve` (T04 logic renamed `decide_reserve`) now drains in the same transaction: accepted -> parked DEBIT then SETTLE applied once (`applied_at` set); an event that does not fit the bet (amount, player, payout) is dead-lettered with the new reason **`INVALID_EVENT`**; rejected (any reason, including ALREADY_CANCELLED and UNKNOWN_PLAYER) -> every parked event dead-lettered `RESERVE_REJECTED`. The reserve's stored response shows the balance after the hold only (it is write-once); the drained operations keep their stored 202 as their replay answer.
- **Expiry job.** `ExpiryJob` in every replica, every 5 s, batches of 500; it also moves parked events older than 24 h to dead letters (`INBOX_EXPIRED`, same SKIP LOCKED pattern).
- **Naive red runs** (conventions/13): the naive variants live in `apps/api/test/naive/*.sql` (never applied by the app) and are copied in as a temporary last migration for the run; some add a `pg_sleep` of 1-5 ms to make the race window deterministic, without changing the logic under test.
- `apps/api/test/db/inbox.test.ts` now expects the third enum value `INVALID_EVENT` (intentional schema change, not a weakened test).
**Alternatives discarded:** storing 409/422 responses as idempotent answers (a corrected settle would hit IDEMPOTENCY_CONFLICT forever); a savepoint (`EXCEPTION` block) per call to turn refusals into return values (subtransaction cost on the hot path, same effect); expiring lazily inside debit (a 409 that commits a RELEASE complicates "refusals change nothing"); locking the bet before the wallet in the expiry job (opposite order to the operations: deadlock); dead-lettering invalid parked events as RESERVE_REJECTED (misleading in the back office) or leaving them until the 24 h job (hides the problem for a day).

## D106 - Idempotency fingerprint and replay rules (2026-12-18, T06, lane A)
**Context:** T06 proves spec 003 CA-3/CA-4/CA-5. The SQL side (insert-first on the `(operation, reserveId)` primary key, stored write-once responses, `idempotentReplay: true`, CONFLICT on another hash) already existed from T04/T05; the open question was what counts as "the same payload".
**Decision:**
- **Fingerprint** = SHA-256 of the canonical JSON of the request *after* zod validation: object keys sorted at every level, no whitespace, so key order and formatting of the body never cause a false conflict.
- **Odds are normalised** to two decimals before hashing (`2.5` = `2.50`, `3` = `3.00`): the contract allows several spellings of the same odds. This was the one gap found (it answered 409 for a genuine retry) and is fixed in `reserveFingerprint`.
- **Money is not normalised:** the contract has one spelling (`10.00`); `10`, `10.0`, `010.00` are `400 VALIDATION_FAILED`, never a replay or a conflict.
- **Everything else is compared as sent:** selection order, market text, `playerId`, and the optional cancel `reason` (adding, changing or dropping it is a different payload, 409). A provider retry resends the same request, so strictness costs nothing and never applies a request that differs from the one stored.
- **Replays** return the stored response (the state at decision time, not the current balance); 202 PARKED answers are replayed as stored (no `idempotentReplay` field in `ParkedResponse`), also after the parked event was applied. Refused calls store nothing (D105).
- Lock order unchanged (D103/D105); T06 adds no SQL.
- **Naive reds:** `apps/api/test/naive/t06-check-then-insert.sql` (no unique key, SELECT-then-INSERT with a 3 ms sleep) and `t06-no-hash-check.sql` (key without payload comparison).
**Alternatives discarded:** hashing the raw body (whitespace/key order would conflict); treating selections as an unordered set (a different body is safer to refuse than to guess); including the `playerId` in the key (spec 003 key is `(operation, reserveId)`; another player reusing a reserveId must be a 409, not a second bet); excluding `reason` from the cancel fingerprint (a silent replay of a different request).
