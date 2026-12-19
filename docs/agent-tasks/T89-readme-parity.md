# T89 (lane A): README parity and cold-start check

Docs and reading only: no containers, no public URL, no CPU-heavy commands (the supervisor will run a clean full-rate load test soon). First `git merge main`.

1. `README.md` and `README.es.md` must say the same thing: compare section by section (headings, numbers, links, evidence file names, costs, credentials). Fix drift in the Spanish file (it is the translation); report anything that is wrong in the English one instead of silently changing figures.
2. Cold-start read: follow the "how to run" and "how to test" steps literally as a reviewer who cloned the repo would, but only by reading: check every command, script path and env variable exists (Glob/Grep), every `scripts\pnpm.cmd` mention has a POSIX alternative or an explanation, and the Windows/Linux note is clear. List what would fail for someone on Linux or macOS and fix the README (not the scripts).
3. Check every link in README.md, README.es.md, AI.md, docs/test-evidence/INDEX.md and docs/ca-traceability.md points to an existing file.
Run `scripts\pnpm.cmd typecheck` and `scripts\pnpm.cmd -r lint` at the repo root (light), COMMIT and report the commit. Edit files only with Edit and Write.
