# Models and orchestration (owner rule, 2026-12-17)

The **supervisor session controls the coding loops completely**: which lane takes which task, which model runs each lane and each task, when a loop stops, is relaunched or re-planned. Loops follow supervisor messages over anything else except the hard limits of PROMPT.md and conventions/03.

## How the loop runs (D014)
The owner keeps three sessions open in the repo root: the supervisor, **agent 1 (lane A)** and **agent 2 (lane B)**. The Ralph plugin keeps one state file per folder, so two Ralph loops cannot share the root. Instead **the supervisor is the loop driver**: it sends one task per message (`SendMessage`), the agent does exactly that task in its worktree and replies, the supervisor checks the evidence, merges, reports to the owner and sends the next task. The iteration cap is the supervisor's (max 3 attempts per task before re-planning). Ralph stays available for a loop launched from inside a worktree folder.

Agents whose session runs in the repo root must work **only inside their worktree**: absolute paths under `D:\dev\gannar - prueba tecnica\.worktrees\loop-a\` (or `loop-b`), `git -C <worktree>` for every git command, and `<worktree>\scripts\pnpm.cmd` / `node <worktree>/scripts/evidence.ts` run from the worktree folder. They never edit files outside their worktree.

## Token budget without losing quality (owner rule, 2026-12-17, D017)
Quality comes from tests, red -> green evidence and the supervisor's review; context size does not add to it. So:
1. **One fresh session per task.** The supervisor opens each task with `node scripts/launch-agent.ts <A|B> --task "<task>"`, which closes the lane's previous window and starts a clean session in the worktree. Everything an agent needs lives in files (PROMPT.md, plan, specs, code, `git log`), never in an old conversation. Small follow-ups on the task just finished (a lint fix) may still go by `SendMessage` to the live session.
2. **Every lane session runs on sonnet.** Tasks marked opus in the plan are delegated whole to one opus subagent (see "Model per task"). Coordination, git and verification reruns stay on sonnet.
3. **Lean supervisor review.** The supervisor reads the evidence files, `git show --stat` and the diff of the risky parts, plus the model counts of the transcripts; not whole transcripts or files it does not need.
4. **Merge and full verification of `main` every two tasks of a lane**, or sooner when the other lane needs the work or a phase closes. Agents run the full workspace check (typecheck, lint, test) before every report, so nothing red reaches the supervisor.
5. **Relaunch after an account switch with a fresh session**: `launch-agent.ts <lane> --task "Resume Txx: check git status and docs/test-evidence, do not redo finished steps, finish and report."`. `--continue` reloads the whole old conversation and is the exception. `scripts/watch-agents.ts` (run by the supervisor under Monitor) reports `LOGGED_OUT <lane>`.

## Where each one runs
| Session | Tree | Branch | Session model |
|---|---|---|---|
| Supervisor | repo root | `main` | `opusplan` (`.claude/settings.json`, not part of the public copy) |
| Lane A | `.worktrees/loop-a` | `loop-a/<phase>` | set by the supervisor in `.worktrees/loop-a/.claude/settings.local.json` |
| Lane B | `.worktrees/loop-b` | `loop-b/<phase>` | set by the supervisor in `.worktrees/loop-b/.claude/settings.local.json` |

Only the supervisor commits on `main` (specs, contract, plan structure, merges). Loops commit only on their branch; the supervisor merges them.

## Model per task
- `IMPLEMENTATION_PLAN.md` has a **Model per task** table. The supervisor fills and changes it.
- Policy: **opus** for tasks where a bug is disqualifying or the design is subtle (money core, idempotency, concurrency, crash durability, risk engine, tuning, security-sensitive auth); **sonnet** for the rest; **haiku** only for mechanical work (renames, translations of existing keys, doc formatting).
- A loop that runs on a different model than the task's must **delegate that whole task to one subagent** (`Agent` tool with `model` set to the task's model, full task text plus PROMPT.md rules), wait for it, re-run the verification itself through `scripts/evidence.ts`, then tick and commit. One subagent at a time.
- To change a lane's session model the supervisor edits that worktree's `settings.local.json` and asks the owner to relaunch the loop (a running session cannot switch its own model).

## Reporting
- After every task commit, and whenever blocked or waiting, the loop sends one line to the supervisor with `SendMessage` (PROMPT.md format). Nothing is "done" until the supervisor has the message.
- The supervisor reports every finished ticket to the owner: task, what it covers, evidence file, anything to watch.
- The supervisor may answer with instructions (next task, stop, redo, model change); the loop applies them at the start of its next round.

## No idle agents (owner rule, 2026-12-19)

- The supervisor keeps the next task of each lane written and ready before the current one ends, and starts the lane with a chain of tasks, not a single one, so it continues on its own.
- When an agent reports or goes idle, it gets its next task in the same turn.
- While one lane measures performance, the other keeps reading and writing code. Only tests, builds and containers wait; the agent checks `docker ps` itself instead of waiting for a message.
- Tasks are handed over with `scripts/launch-agent.ts <lane> --task`, which never asks the owner to approve anything.
