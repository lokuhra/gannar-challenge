# Loop Engineering and autonomy

Method: `base-method.md` (kept at `D:\dev`), applied by the `loop-task` skill (`.claude/skills/loop-task/`).

- Sources of truth in order: `specs/` -> `IMPLEMENTATION_PLAN.md` -> `docs/decisions.md`. Chat is exploration; approved things live in files.
- Model `opusplan`: Opus plans, writes specs and reviews (plan mode); Sonnet runs the loops.
- Loop: `/ralph-loop:ralph-loop "Follow the instructions in PROMPT.md" --max-iterations 20` or `/goal <verifiable condition>, or stop after 20 turns`. **Never without a cap.** Cancel with `/ralph-loop:cancel-ralph`. Ralph's hook needs `jq` on PATH (it is).
- Loop cycle: take first unchecked task whose dependencies are done -> write the test of the acceptance criterion -> implement -> validate through `scripts/evidence.mjs` -> tick the plan, add a line to the loop log, commit.
- Fresh-context review after each phase (`code-review`, plus `security-review` for money/auth code). Fix what is real and re-validate.
- **Autonomous mode** (when the owner starts a loop): do not ask the owner; choose the safest simplest option that respects specs and `conventions/`, record it in `docs/decisions.md` (D001, D002...), continue. It does NOT allow: push, deploy, creating remotes, publishing, weakening tests or money/security rules.
- A task failing 3 rounds in a row: change approach or split it; if still impossible mark `[~]` with the reason and move on.
- Max two loops in parallel, each in its own worktree and branch; one agent at a time inside a loop (shared usage limit).
- Owner change requests are queued in a list and only turned into tasks when the owner says "plan and send".
