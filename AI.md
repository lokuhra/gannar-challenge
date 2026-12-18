# AI usage

Required deliverable (CA-15). Appended after every task: tools used, prompts that worked, answers discarded, and how each thing was verified.

## Tools
- Claude Code (Opus for planning/review, Sonnet for implementation loops) with the Ralph loop plugin.
- Skills: see `skills-lock.json` and the table in `CLAUDE.md`.

## Log
<!-- one entry per task: Txx - what was asked - what was kept - what was discarded and why - how it was verified (evidence file) -->

### T00 - specs, contract and plan (supervisor, Opus)
- **Asked:** turn the brief into specs, a frozen OpenAPI contract and a two-lane plan; pull GANNAR's visual identity.
- **Kept:** risk model with hard limits enforced under the wallet lock plus a behavioural score mapped to levels; PL/pgSQL hot path; implicit debit for settle-before-debit; sharded event liability.
- **Discarded:** Redis locks and in-memory queues for money (second source of truth, lost on crash); parking early settles until the debit arrives (bets could hang forever); a first token extraction by fetching the site's text only (no CSS in it) replaced by the CSS sheets and the owner's scraping.
- **Verified:** contract linted with Redocly (`docs/test-evidence/*-T00-openapi-lint-pass.txt`; the earlier FAIL runs are kept); scraped SVGs and CSS checked for scripts before use.

### T20 - diagram 1: components, bet journey, failures (lane B, Sonnet)
- **Asked:** Mermaid diagrams for the component view, the reserve -> debit -> settle journey with retries, out-of-order cases and the failure scenarios, derived only from specs 002, 003 and 005.
- **Kept:** 8 Mermaid blocks (components, API instance internals, bet journey, out-of-order events, instance death, Postgres restart, retry storm, crash mid-batch) plus a failure table that links each failure to the acceptance criterion that proves it.
- **Discarded:** a first run of mermaid-cli with default settings (no Chromium in the container); fixed with a puppeteer config pointing to the image's Playwright Chromium (D900).
- **Verified:** `docs/test-evidence/*-T20-diagram1-pass.txt` (8 charts rendered, no syntax errors in the SVGs); the earlier FAIL run is kept.

### T20a - diagram 1 follow-up (lane B)
- **Asked:** align section 2.1 with the corrected spec 003 / contract (late debit `200 ALREADY_APPLIED`; cancel before reserve `202 PARKED`).
- **Kept:** the two-line edit, done directly in this session instead of delegating to a haiku subagent (a subagent would cost more than the edit itself).
- **Verified:** re-render through `scripts/evidence.ts` (`docs/test-evidence/*-T20a-diagram1-pass.txt`), SVG 4 contains the new text; no red step (docs exception, conventions/13).
### T01 - monorepo scaffold and API skeleton (lane A, Sonnet)
- **Asked:** pnpm workspace, strict TS, ESLint/Prettier/Vitest, NestJS on Fastify with zod config, `/health` and `/ready`, dev Postgres 17, API Dockerfile.
- **Kept:** `typescript ~6.0` (typescript-eslint peers stop at <6.1; TS 7 installs with an unmet peer warning); swc plugin for Nest decorators in Vitest; `include-workspace-root=true` so `pnpm -r` also lints and tests the root; a repo test that fails on any `.js/.mjs/.cjs` source.
- **Discarded:** the plan's verification line `pnpm -r typecheck lint test` (pnpm passes `lint test` as arguments to `typecheck`, so only typecheck ran; chained the three runs instead); ESLint on `scripts/` (supervisor's tooling, not product code); `no-unsafe-class-instance-assignment` rule (false positive on Nest option bags).
- **Verified:** `docs/test-evidence/20261218T0020-T01-scaffold-pass.txt`; also built the Docker image and ran it against the compose Postgres: `/health` 200 and `/ready` 200, then removed container, volume and image.

### T02 - `packages/contracts` (lane A, Sonnet subagent driven by the Opus lane session)
- **Asked:** zod schemas and types for the whole contract, enum parity and example validation against `contracts/openapi.yaml`, bigint money/odds helpers with property tests; revert the T01 exclusion of `scripts/` from lint/format.
- **Kept:** hand-written zod per area with a schema/body registry; tests that walk the OpenAPI document so a new schema, enum or example without a zod counterpart fails; `toJSONSchema` shape parity; `fast-check` property tests; payout = exact bigint product rounded once half up to the cent (D101), mismatch when off by more than 1 cent.
- **Discarded:** runtime codegen from OpenAPI (less control over money formats); query-parameter schemas and SSE/metrics bodies (not JSON bodies, left to the endpoints); split red runs per CA (one combined red run, 22/25 failing on stub exports).
- **Verified:** red `docs/test-evidence/20261218T0024-T02-contracts-red-FAIL.txt`, green `docs/test-evidence/20261218T0028-T02-contracts-pass.txt` (re-run by the lane session); `-r typecheck` and `-r lint` green, including `scripts/`.

### T03 - database schema, migrations and constraints (lane A, Opus, done in the lane session)
- **Asked:** node-pg-migrate SQL migrations for the 16 tables of the plan, constraint tests (negative balance, held > balance, duplicate operation key, immutable ledger), rule set v1 seed, operators from env hashes.
- **Kept:** constraints as the last line of defence: money domain, named wallet CHECKs, per-kind ledger delta CHECK, append-only triggers (ledger, decisions, rule_audit, level history, rule_sets), write-once operation response, generated `net_liability` plus recorded shard for exact releases, DB enums checked against the `contracts` package, active rule set = highest version (D102). Tests create one migrated database per file on the dev Postgres and also check that the migrations reverse and re-apply.
- **Discarded:** an `is_active` flag on rule sets (mutable row); seeding operators in SQL (hashes would end up in git); `pnpm deploy --legacy` in the API image (re-resolved without the lockfile, broke with a workspace dependency).
- **Verified:** red `docs/test-evidence/20261218T0040-T03-schema-red-FAIL.txt` (tables missing), green `docs/test-evidence/20261218T0045-T03-schema-pass.txt` (74 tests); `-r typecheck`, `-r lint`, `-r test` green; API image built, `/ready` 200 against dev Postgres, container and image removed.


### T29 - diagram 2, AWS production and cost (lane B)
- **Asked:** draw.io AWS diagram, per-service justification and discarded alternatives, guarantee-to-AWS mapping, monthly cost in us-east-1 and sa-east-1.
- **Used:** one opus subagent (per the model table) with the public AWS price list JSON read on 2026-12-17; `docs/diagrams/02-aws-cost.ts` recomputes the cost.
- **Discarded:** CloudFront on the provider API, NAT gateway, ElastiCache, SQS (D901).
- **Verified:** `scripts/check-diagram-exports.ts` (red run first, then green). I fixed its regex, which matched mermaid's embedded CSS. Not verified: the `.drawio` was never opened (no draw.io CLI), only its XML structure was checked; p99 on AWS is unmeasured.


### T21 - packages/ui (lane B)
- **Asked:** GANNAR-themed shadcn/Radix components, tokens test (CA-10), components render in tests.
- **Used:** radix-ui, sonner, lucide-react, cva-free thin wrappers over the `gnr-*` classes of design/gannar/tokens.css; Tailwind only through theme tokens in `src/styles.css`.
- **Discarded:** running `shadcn init` (it would write default palette colors, violating CA-10); hand-written wrappers instead.
- **Verified:** red `20261218T0041-T21-ui-red-FAIL.txt`, green `20261218T0043-T21-ui-pass.txt`, full workspace `20261218T0043-T21-full-pass.txt`. Not verified: visual rendering in a browser (no app yet; T23).

### T22 - packages/i18n (lane B)
- **Asked:** next-intl messages en/es/pt for every UI text and contract code, key parity, ICU plurals, Intl helpers.
- **Used:** next-intl `createTranslator` in the plural test; contract enums imported from `packages/contracts` so a new code without a message fails.
- **Discarded:** hand-written number/date formatting; translating raw demo API labels (D902).
- **Verified:** red `20261218T0048-T22-i18n-red-FAIL.txt` (28 assertion failures on stub exports), green `20261218T0049-T22-i18n-pass.txt`. Not verified: translation quality by a native speaker; es/pt wording is mine.
### T04 - reserve (lane A, Opus subagent driven by the lane session)
- **Asked:** `wallet_reserve` PL/pgSQL (idempotent insert, wallet `FOR UPDATE`, hard limits against the stored level, event-liability shards, HOLD ledger row, bet, decision) and `POST /v1/wallet/reserve` (constant-time provider key, zod pipe with the `contracts` schemas, pure checks in TypeScript).
- **Kept:** one PL/pgSQL round trip; pure checks in TS passed into the function, which writes the decision for accepted and rejected bets alike; event liability locked in ascending `event_id` and touched only when every other check passed; level multiplier on money caps and velocity only; canonical-JSON SHA-256 for idempotency; contract Error body for every failure, including Fastify's own parse errors (D103).
- **Discarded:** a Fastify `setErrorHandler` (Nest already routes framework errors through its filters; overriding it triggered FSTWRN004); savepoints per event; scaling min stake by level.
- **Verified:** red `docs/test-evidence/20261218T0055-T04-reserve-red-FAIL.txt` (44 of 47 failing on assertions against stubs); naive-implementation red `docs/test-evidence/20261218T0058-T04-reserve-naive-red-FAIL.txt` (no wallet `FOR UPDATE`, no event row lock, no conditional update: 13 bets accepted under a cap that fits 4, shards summing 65.00 over a 50.00 cap); green `docs/test-evidence/20261218T0101-T04-reserve-pass.txt` (55 tests); full workspace check `docs/test-evidence/20261218T0101-T04-full-pass.txt`. Not verified: the production image build (see the open issue in the T04 report about `contracts` at runtime).
### T04a - contracts loadable by the compiled API (lane A, Sonnet, direct)
- **Asked:** make the production image start and answer `/ready` and a reserve through compiled code.
- **Kept:** `dist` build + `exports` with a `source` condition for tests (D104); image check as a host script (Docker only).
- **Discarded:** esbuild bundling; `main`-only dist; ESM output.
- **Verified:** red `*-T04a-image-red-FAIL.txt` (`Cannot find module 'contracts'`), green `*-T04a-image-pass.txt` (/ready 200, reserve 200 ACCEPTED), full check `*-T04a-full-pass.txt`.
### T05 - debit, settle, cancel, out-of-order, expiry (lane A, Opus subagent)
- **Asked:** `wallet_debit` / `wallet_settle` / `wallet_cancel` PL/pgSQL and endpoints, implicit debit on settle-before-debit, parked events drained on an accepted reserve and dead-lettered on a rejected one, cancel tombstones, `PAYOUT_EXCEEDS_POTENTIAL` 422, expiry job with `FOR UPDATE SKIP LOCKED` (spec 003 CA-6, CA-7, CA-7b, CA-9, CA-10).
- **Kept:** refusals RAISE a custom SQLSTATE so the whole call (idempotency key included) rolls back; one `post_ledger` helper posting each ledger row with the same wallet deltas; shared `*_problem` checks used by the endpoints and by the inbox drain (which dead-letters instead of raising); `wallet_reserve` wraps the T04 logic (renamed `decide_reserve`) and drains in the same transaction; expiry claims bet and wallet rows with SKIP LOCKED and locks event rows of the batch in ascending order (D105).
- **Discarded:** storing 409/422 as idempotent responses; an EXCEPTION block per call; lazy expiry inside debit; copying the whole reserve function into the new migration (rename + wrapper instead).
- **Verified:** red against SQL stubs, all on assertions: `*-T05-operations-red-FAIL.txt`, `*-T05-state-machine-red-FAIL.txt`, `*-T05-expiry-red-FAIL.txt`, `*-T05-settle-before-debit-red-FAIL.txt`, `*-T05-parked-red-FAIL.txt`, `*-T05-parked-then-rejected-red-FAIL.txt`. Naive-implementation reds (`apps/api/test/naive/*.sql`): early settle refused (`*-settle-before-debit-naive-red-FAIL.txt`), parked events never drained (`*-parked-naive-red-FAIL.txt`), rejected reserve leaves parked events pending (`*-parked-then-rejected-naive-red-FAIL.txt`), expiry without SKIP LOCKED double-releases holds until the `wallets_held_non_negative` CHECK fires (`*-expiry-naive-red-FAIL.txt`), operations without wallet/bet row locks double-apply (`*-concurrency-naive-red-FAIL.txt`). Green: `*-T05-operations-pass.txt`; full workspace check `*-T05-full-pass.txt`. Not verified: behaviour under the 1,000 req/s load (T13) and replay after an API restart (T06).
