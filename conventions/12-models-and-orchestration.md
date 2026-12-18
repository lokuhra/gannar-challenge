# Models and orchestration (owner rule, 2026-12-17)

The **supervisor session controls the coding loops completely**: which lane takes which task, which model runs each lane and each task, when a loop stops, is relaunched or re-planned. Loops follow supervisor messages over anything else except the hard limits of PROMPT.md and conventions/03.

## Where each one runs
| Session | Tree | Branch | Session model |
|---|---|---|---|
| Supervisor | repo root | `main` | `opusplan` (`.claude/settings.json`) |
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
