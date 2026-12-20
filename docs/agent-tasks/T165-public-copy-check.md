# T165 (lane B): prove the public copy builds and tests without the removed files

The clean copy is at `C:/Users/leand/AppData/Local/Temp/claude/s/656353769267/scratchpad/publish-copy` (read-only for you; built by `scripts/prepare-publish.ts`, no remote, never push from it). Edit files only with Edit and Write; do not modify the copy's git history. Work on a throwaway second clone: `git clone <publish-copy> <scratchpad>/publish-verify` (the same scratchpad folder) and delete only that clone when done.

1. In the verify clone, confirm the removed paths are really absent (`design/gannar/reference*`, `design/gannar/icons`, the brief PDF, `.claude/settings.json`, `.claude/skills` except `loop-task`).
2. Run with `scripts\pnpm.cmd` from the verify clone: install, lint, typecheck, `apps/web` unit tests and build. Note that your T163 skip paths (icons and reference PNGs) are exercised here for the first time: report which tests skipped and that no test failed because of a missing file. If one fails, fix it in your branch (not in the clone), commit, and re-run.
3. Check every relative link in `README.md`, `README.es.md`, `AI.md`, `docs/*.md` and `specs/*.md` in the clone points to a file that exists there (a small script is fine; keep it in `scripts/` with a test or ad-hoc, and save the run as evidence).
4. Save every run with `node scripts/evidence.ts T165 <name> -- <command>` (from your worktree, pointing the command at the verify clone); verify counts are not zero. Report the result and the list of broken links, if any.
