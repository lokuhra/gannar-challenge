# Git and delivery

- The commit history is a deliverable: reviewers read it to see the work. Small, meaningful commits.
- Conventional commits in English with the task id: `feat(T05): ...`, `fix(T05): ...`, `test(T05): ...`, `docs(T05): ...`.
- One task = one commit group; the plan checkbox, the code, the tests and the evidence file land together.
- Branch per task from `main` (`task/Txx-slug`); a worktree under `.worktrees/` only if two loops run in parallel (max two).
- **Push, deploy, creating the remote repo or publishing anything requires the owner's explicit OK each time.**
- Final deliverables checklist lives in `IMPLEMENTATION_PLAN.md` (public HTTPS URL, public repo, two diagrams, README, load test, AI.md, 5 minute video).
- `AI.md` is the summary for the reviewers (tools, delegation, where the AI was wrong, limits); the per-task entry (asked, kept, discarded, verified) is appended at the end of each task to `docs/ai-log.md`.
