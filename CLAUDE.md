# Gannar challenge: sports-betting risk wallet

Senior fullstack technical challenge (brief: `prueba-tecnica-senior-fullstack-developer-gannar-req-2026-0010.pdf`). We build, test and deploy a service that decides in real time whether to accept a bet and keeps simulated balances consistent under load and failures. Stack: Node.js + TypeScript, PostgreSQL, React/Next.js panel. Pass mark 70/100; a duplicated charge, a negative balance or a broken risk rule found in review traffic is an automatic fail.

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
- [10 Loop engineering and autonomy](conventions/10-loop-and-autonomy.md)

New rule from the owner = new file (or edit) in `conventions/` and a line here. Do not keep rules only in memory or chat.

## Commands

- JS toolchain only via `scripts\pnpm.cmd <args>` (container). Never on the host.
- Saved test run: `node scripts\evidence.mjs <task-id> <name> -- <command>`.
- Loop: `/ralph-loop:ralph-loop "Follow the instructions in PROMPT.md" --max-iterations 20`.

## Skills by stage

| Stage | Skills |
|---|---|
| Design / spec | `brainstorming`, `spec-driven-development` |
| Plan | `planning-and-task-breakdown`, `planning-with-files` |
| Threats | `threat-model`, `stride-analysis-patterns` |
| Backend Node/TS | `fastify-best-practices` (installed), `security-and-hardening`, `sharp-edges` |
| PostgreSQL / concurrency | `supabase-postgres-best-practices` |
| Frontend React/Next | `vercel-react-best-practices` (installed), `accessibility`, `web-design-guidelines`, `impeccable`, `frontend-design` |
| Load / performance | `k6-load-testing` (installed) |
| Diagrams | `aws-architecture-diagram` (installed, draw.io), `guide` topic `diagrams` |
| Execution | `loop-task` (this repo), `/ralph-loop:ralph-loop`, `/goal` |
| Review / audit | `code-review`, `security-review`, `differential-review`, `semgrep`, `supply-chain-risk-auditor`, `owasp-top-10-testing`, `api-security-testing` |

Skills installed from third parties are pinned in `skills-lock.json`.
