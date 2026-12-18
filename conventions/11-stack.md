# Stack (owner decision, 2026-12-17)

Use exactly this stack. Adding a library outside it needs a justification in the task report and a line in `docs/decisions.md`.

## Backend (`apps/api`)
- **NestJS 11** on the **Fastify adapter** (`@nestjs/platform-fastify`): Nest gives modules and dependency injection; Fastify keeps the throughput we need for 1,000 req/s. Skills: `nestjs-best-practices`, `fastify-best-practices`.
- Modules: `wallet` (provider operations), `risk`, `rules`, `backoffice`, `demo` (match/players generator), `health`, `metrics`. Controller (validate and delegate) -> service (logic) -> repository (SQL).
- Validation with **zod** schemas shared from `packages/contracts` through a Nest validation pipe; no class-validator.
- PostgreSQL 17 with the **`pg`** driver (no ORM on the hot path), money-critical steps in **PL/pgSQL functions** (spec 003), SQL migrations with `node-pg-migrate` (SQL files, forward only).
- Logs with **`nestjs-pino`** (JSON), metrics with **`prom-client`**.
- Tests with **Vitest** (+ `unplugin-swc` for decorators) and Supertest-style `app.inject()`; integration tests against a real Postgres.

## Frontend (`apps/web`, one Next.js app: player front at `/`, back office at `/backoffice`)
- **Next.js 16 (App Router) + React 19 + TypeScript strict.**
- **Tailwind CSS v4** with the GANNAR tokens (`design/gannar/tokens.css`, `@theme inline`). Skill: `tailwind-v4-shadcn`.
- **shadcn/ui on Radix UI**, components in `packages/ui` themed with the tokens; icons from **`lucide-react`** only. Skill: `shadcn`.
- **TanStack Query (React Query)** for all server state (queries, mutations, invalidation); initial data from Server Components where it helps. Skill: `tanstack-query-best-practices`.
- **Zustand** for client-only state (bet slip, UI preferences, simulator controls); never to cache server data. Skill: `zustand-state-management`.
- **next-intl** for i18n (`en`, `es`, `pt`), messages in `packages/i18n`.
- Next route handlers act as the BFF: the provider API key and operator session never reach the browser.
- Live back office overview over **Server-Sent Events** (same pattern gannar.com uses).
- Skills: `vercel-react-best-practices`, `accessibility`, `web-design-guidelines`, `impeccable`, `frontend-design`.

## Other pieces
- `apps/simulator`: Node + TypeScript CLI (`tsx`), `undici` HTTP client, seeded RNG.
- `packages/contracts`: zod schemas + types generated against `contracts/openapi.yaml` (single source for API shapes).
- `loadtest/`: **k6** (run in its official container image, pinned by digest).
- Monorepo with **pnpm workspaces**; everything runs through `scripts\pnpm.cmd` (conventions/09).

## TypeScript everywhere (owner rule)
- Every source file is TypeScript (`.ts` / `.tsx`): API, web, simulator, shared packages, k6 scripts (k6 runs TypeScript natively), repo scripts (`scripts/*.ts`, run with Node 24 type stripping) and tool configs where the tool accepts it (`eslint.config.ts`, `next.config.ts`, `vitest.config.ts`, `playwright.config.ts`).
- No plain `.js` / `.mjs` source files. Exceptions only for generated output or a tool that cannot read TypeScript, recorded in `docs/decisions.md`.
- `tsconfig` strict flags in conventions/02 apply to every package; `tsc --noEmit` runs for every package in CI and in each task's verification.
