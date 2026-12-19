# T114 (lane A): audit the delivery against the brief

Run `git merge main` first. Act as a strict GANNAR reviewer who wants to fail us.

1. Read the brief `prueba-tecnica-senior-fullstack-developer-gannar-req-2026-0010.pdf` requirement by requirement (and specs/001). For each one: where is it met, which test or saved evidence proves it, and is what README.md, README.es.md, AI.md and docs/reviewer-guide.md claim about it true of the code today?
2. Write docs/self-check.md: one table row per requirement (met / partial / missing), with the file that proves it, then the gaps ordered by how much rubric score they risk. Be honest: T58, T60 and T61 are partial.
3. Fix only wrong or stale statements in the documents; do not change product code or tests — list those gaps for the supervisor.
4. Lane B is running the web e2e: no benchmarks, k6 or crash tests. Commit on your branch and report. Edit files only with Edit and Write.
