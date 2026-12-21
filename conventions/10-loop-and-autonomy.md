# Loop Engineering and autonomy

Method: `base-method.md` (kept at `D:\dev`), applied by the `loop-task` skill (`.claude/skills/loop-task/`, the only skill kept in the public copy).

- Sources of truth in order: `specs/` -> `IMPLEMENTATION_PLAN.md` -> `docs/decisions.md`. Chat is exploration; approved things live in files.
- Model `opusplan`: Opus plans, writes specs and reviews (plan mode); Sonnet runs the loops.
- Loop: `/ralph-loop:ralph-loop "Follow PROMPT.md. Your lane is A." --max-iterations 20` (or lane B), or `/goal <verifiable condition>, or stop after 20 turns`. **Never without a cap.** Cancel with `/ralph-loop:cancel-ralph`. Ralph's hook needs `jq` on PATH (it is).
- Loop cycle: take first unchecked task whose dependencies are done -> write the test of the acceptance criterion -> implement -> validate through `scripts/evidence.ts` -> tick the plan, add a line to the loop log, commit.
- Fresh-context review after each phase (`code-review`, plus `security-review` for money/auth code). Fix what is real and re-validate.
- **Autonomous mode** (when the owner starts a loop): do not ask the owner; choose the safest simplest option that respects specs and `conventions/`, record it in `docs/decisions.md` (D001, D002...), continue. It does NOT allow: push, deploy, creating remotes, publishing, weakening tests or money/security rules.
- A task failing 3 rounds in a row: change approach or split it; if still impossible mark `[~]` with the reason and move on.
- Max two loops in parallel, each in its own worktree and branch; one agent at a time inside a loop (shared usage limit).

## Supervisor and lanes (D011)
| Role | Where | Owns | Never touches |
|---|---|---|---|
| **Supervisor** (owner's main chat, Opus) | main tree | `specs/`, `contracts/`, `docs/` (except evidence and diagrams), plan structure, merges, phase reviews, deploy (owner OK), README, reporting | feature code |
| **Lane A** (backend loop) | `.worktrees/loop-a`, branch `loop-a/<phase>` | `apps/api`, `packages/contracts`, `loadtest/chaos`, `infra/dev`, `scripts/smoke.ts`, root tool configs | `apps/web`, `apps/simulator`, `packages/ui`, `packages/i18n`, `contracts/` |
| **Lane B** (front loop) | `.worktrees/loop-b`, branch `loop-b/<phase>` | `apps/web`, `apps/simulator`, `packages/ui`, `packages/i18n`, `docs/diagrams`, `docs/aws-cost.md`, `loadtest/k6`, `loadtest/run.ts`, `infra/prod`, `scripts/deploy-bosgame.ts` (D018) | `apps/api`, migrations, `infra/dev`, `contracts/` |

- Tasks in `IMPLEMENTATION_PLAN.md` carry a lane tag `[A]`, `[B]` or `[S]`. A loop takes only tasks of its lane.
- `contracts/openapi.yaml` is frozen; only the supervisor changes it, additively. A loop that needs a change stops that task and reports it.
- Decision numbers: supervisor D001-D099, lane A D100-D899, lane B D900+.
- Lane B builds against the contract (typed client from `packages/contracts`). The supervisor merges each lane branch into `main` after checking its evidence, and merges `main` back into the other lane when it needs that work (for example lane A endpoints for lane B's e2e).
- Both loops report every task to the supervisor with `SendMessage`; **the supervisor reports every finished ticket to the owner** (what it covers, evidence file, anything to watch).
- Models, worktrees and control of the loops: `conventions/12-models-and-orchestration.md`.
- Owner change requests are queued in a list and only turned into tasks when the owner says "plan and send".
