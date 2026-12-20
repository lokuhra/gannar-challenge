# T163 (lane B): documents must not link to files the public copy removes

The public copy (see `scripts/prepare-publish.ts`) removes `design/gannar/reference*` screenshots, `design/gannar/icons`, the brief PDF, `.claude/settings.json` and every `.claude/skills` entry except `loop-task`. Edit files only with Edit and Write.

1. First `git merge main` into your branch (docs and scripts changed).
2. Find every link or mention in `README.md`, `README.es.md`, `AI.md`, `docs/`, `specs/`, `conventions/`, `CLAUDE.md` that points to a removed path. For each: keep the text but say the file is not part of the public copy, or point to the surviving equivalent (`docs/design-tokens.md`, `docs/brief-compliance.md`). Do not delete facts.
3. Check that nothing in `apps/web` or its tests needs a removed file (the build and the tests must not read them). Run `scripts\pnpm.cmd` build + lint + typecheck + unit tests, with evidence via `node scripts/evidence.ts T163 <name> -- <command>`, and check test counts are not zero.
4. Tick T154 in `IMPLEMENTATION_PLAN.md` if its entry is missing, with the commit and evidence names. Commit and report the list of changed links.
