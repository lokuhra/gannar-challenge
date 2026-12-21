# Gannar challenge: sports-betting risk wallet

Senior fullstack technical challenge (brief: `prueba-tecnica-senior-fullstack-developer-gannar-req-2026-0010.pdf`, not part of the public copy; its line-by-line check is `docs/brief-compliance.md`). We build, test and deploy a service that decides in real time whether to accept a bet and keeps simulated balances consistent under load and failures. Stack: NestJS (Fastify adapter) + TypeScript, PostgreSQL, Next.js + Tailwind v4 + shadcn/Radix + lucide-react + TanStack Query + Zustand (`conventions/11-stack.md`). Pass mark 70/100; a duplicated charge, a negative balance or a broken risk rule found in review traffic is an automatic fail.

Rubric (where the points are): money consistency under load and crashes 25, risk detection/rules/levels and their justification 20, infrastructure and diagrams 15, measured performance 15, front + simulator + back office in GANNAR style 10, judgement/decisions/alternatives/AI use 10, code quality and tests 5.

## Sources of truth, in order

1. `specs/` : what the product does and its acceptance criteria (CA-1...). Start with `specs/001-challenge-requirements.md`.
2. `IMPLEMENTATION_PLAN.md` : prioritized tasks (Txx), each with a verification command, plus the loop log.
3. `docs/decisions.md` : every decision numbered (D001...), with reason and discarded alternatives.

Chat is exploration; approved things live in files. If a task contradicts a spec, fix the task.

## Conventions (read the ones that apply before working)

Each rule lives in its own file under `conventions/`:

- [01 Language and i18n](conventions/01-language-and-i18n.md): everything in English, UI via i18n `en`/`es`/`pt`
- [02 Code style and design](conventions/02-code-style.md)
- [03 Money and consistency](conventions/03-money-and-consistency.md): hard rules, disqualifying if broken
- [04 Testing and evidence](conventions/04-testing-and-evidence.md): every test run is saved in `docs/test-evidence/`
- [05 Security](conventions/05-security.md)
- [06 Observability](conventions/06-observability.md)
- [07 GANNAR visual identity](conventions/07-design-gannar.md)
- [08 Git and delivery](conventions/08-git-and-delivery.md)
- [09 Environment (Windows host, containers)](conventions/09-environment.md)
- [10 Loop engineering, supervisor and lanes](conventions/10-loop-and-autonomy.md)
- [11 Stack](conventions/11-stack.md): NestJS, Next.js, Tailwind v4, shadcn/Radix, lucide-react, TanStack Query, Zustand; TypeScript everywhere
- [13 TDD](conventions/13-tdd.md): red -> green -> refactor, with the failing run saved as evidence before the passing one
- [14 Code quality doctors](conventions/14-code-quality-doctors.md): react-doctor zero findings on `apps/web`, nestjs-doctor >= 98 and zero errors on `apps/api`; enforced on every push
- [12 Models and orchestration](conventions/12-models-and-orchestration.md): the supervisor controls the loops and their models; loops report every task

New rule from the owner = new file (or edit) in `conventions/` and a line here. Do not keep rules only in memory or chat.

## Who does what

This repo runs one **supervisor** session (repo root, `main`) and two **coding loops** in worktrees (lane A backend in `.worktrees/loop-a`, lane B front/simulator/diagrams in `.worktrees/loop-b`), see `conventions/10` and `conventions/12`. The supervisor decides each loop's model and reports every finished ticket to the owner. Visual identity: `docs/design-tokens.md` and `design/gannar/`.

## Commands

- JS toolchain only via `scripts\pnpm.cmd <args>` (container). Never on the host.
- Saved test run: `node scripts\evidence.ts <task-id> <name> -- <command>`.
- Loop lane A (chat opened in `.worktrees/loop-a`): `/ralph-loop:ralph-loop "Follow PROMPT.md. Your lane is A." --max-iterations 20`
- Loop lane B (chat opened in `.worktrees/loop-b`): `/ralph-loop:ralph-loop "Follow PROMPT.md. Your lane is B." --max-iterations 20`

## Skills by stage

| Stage | Skills |
|---|---|
| Design / spec | `brainstorming`, `spec-driven-development` |
| Plan | `planning-and-task-breakdown`, `planning-with-files` |
| Threats | `threat-model`, `stride-analysis-patterns` |
| Backend NestJS | `nestjs-best-practices`, `fastify-best-practices`, `security-and-hardening`, `sharp-edges` |
| PostgreSQL / concurrency | `supabase-postgres-best-practices` |
| Frontend Next.js | `vercel-react-best-practices`, `shadcn`, `tailwind-v4-shadcn`, `tanstack-query-best-practices`, `zustand-state-management`, `accessibility`, `web-design-guidelines`, `impeccable`, `frontend-design` |
| Load / performance | `k6-load-testing` |
| Diagrams | `aws-architecture-diagram` (draw.io) |
| Execution | `loop-task` (this repo), `/ralph-loop:ralph-loop`, `/goal` |
| Review / audit | `code-review`, `security-review`, `differential-review`, `semgrep`, `supply-chain-risk-auditor`, `owasp-top-10-testing`, `api-security-testing` |

Skills installed from third parties are pinned in `skills-lock.json`.
