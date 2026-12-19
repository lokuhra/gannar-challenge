# T115 (lane A): quality gates on main, and is the repository safe to publish

Run `git merge main` first.

1. Run the quality gates of conventions/14 (`scripts/check-quality.ts`) on the merged code and save the run. Fix any finding in your own folders; list findings in apps/web for the supervisor.
2. The repository will be made public with its whole history. Audit every commit and every tracked file, without publishing or sending anything anywhere: secrets and tokens (run a scanner such as gitleaks in a container, offline, plus your own greps over `git log -p`), server `.env` values, private hosts and user names, the owner's personal data beyond git authorship, files of other projects, binaries over 5 MB, third-party material we may not redistribute. Write docs/publish-check.md: each finding, where (path and commit, never the secret itself), risk, proposed fix. Do not rewrite history or delete anything.
3. Lane B is running the web e2e: no benchmarks, k6 or crash tests. Save runs with `node scripts/evidence.ts T115 <name> -- <command>` (never save a secret value in evidence), commit on your branch and report. Edit files only with Edit and Write.
