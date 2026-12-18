---
name: loop-task
description: Develop a task or module of the Gannar betting-risk challenge with spec-guided Loop Engineering - short spec in specs/ with acceptance criteria, tasks in IMPLEMENTATION_PLAN.md, an implement -> validate -> commit loop with an iteration cap, saved test evidence, and a fresh-context review at the end. Use when the owner says "do it with a loop", "Loop Engineering for T05", "start the risk engine module" or similar in this repo.
---

# Loop Engineering in the Gannar challenge

Base method: `D:\dev\base-method.md`. Repo rules: `CLAUDE.md` and `conventions/`. This skill is the same method used in `another-project`, adapted to Node/TypeScript + PostgreSQL.

## 0. Before anything

1. Read `CLAUDE.md` and the `conventions/` files that apply (always `03-money-and-consistency` and `04-testing-and-evidence`).
2. Branch `task/Txx-<slug>` from `main`; a worktree in `.worktrees/Txx` only when a second loop runs in parallel.
3. **Model:** spec and plan in plan mode (Opus via `opusplan`). Leave plan mode (Sonnet) to run the loop.

## 1. Short spec (before coding)

- File `specs/NNN-<slug>.md` from `specs/_template.md`. Use `brainstorming` if the scope is unclear.
- Numbered acceptance criteria (CA-1...), each verifiable by a test or a command, each naming the test file that proves it.
- A `## Threats` section (short STRIDE; `threat-model` when the module touches money, auth or rules).
- Autonomous mode: no wait for approval; mark the spec `Approved (autonomous decision)` and record decisions in `docs/decisions.md`.

## 2. Plan

- Add tasks to `IMPLEMENTATION_PLAN.md` (description, criteria, verification command, dependencies, folders, size). Use `planning-and-task-breakdown`.
- **Stop condition:** every CA has a passing, saved test + lint/typecheck clean.
- **Iteration cap:** 20 by default. No cap, no start.

## 3. The loop

Repeat until the stop condition or the cap:

1. Take the first unchecked task.
2. TDD (`conventions/13-tdd.md`): write the test of the CA, save the red run (`<name>-red`), then the minimum code to green, then refactor.
3. **Validate** (backpressure) always through the evidence wrapper:
   - `node scripts/evidence.ts Txx <name> -- scripts\pnpm.cmd --filter <pkg> test <files>`
   - typecheck/lint: `scripts\pnpm.cmd -r typecheck`, `scripts\pnpm.cmd -r lint`
   - Only the tests of what you touch while iterating; the full suite once at the end of the task.
4. If red: read the error, fix, validate again. Never tick on red.
5. If green: tick the plan, add a line to `## Loop log`, append to `AI.md`, commit locally (`feat(Txx): ...`) with plan + evidence in the same commit.

3 failed rounds in a row, or something the spec does not cover: change approach and record it (autonomous mode) in `docs/decisions.md`.

### Autonomous mode (typed by the owner)

```
/ralph-loop:ralph-loop "Follow the instructions in PROMPT.md" --max-iterations 20
/goal every CA of specs/NNN-<slug>.md has a passing saved test and typecheck+lint are clean, or stop after 20 turns
```

## 4. Close

1. Full suite saved as evidence: unit + integration + e2e; for money modules also the concurrency, retry-storm, crash/restart and reconciliation tests.
2. **Fresh-context review:** `code-review` (standards + spec vs CA); `security-review` for money/auth code. Fix what is real and re-validate.
3. **Verify for real:** hit the running endpoint with the local stack up, or drive the UI with Playwright. "The build passed" is not "it works".
4. If behaviour changed, update the spec in the same commit and mark it `Implemented`.
5. Summary to the owner (Spanish chat): CAs covered, iterations used, evidence files, and what could not be tested.

## What the loop does NOT do without an explicit request

Push, create remotes, deploy, publish, run the JS toolchain on the host, change a frozen contract outside a contract task, add dependencies without justifying them.
