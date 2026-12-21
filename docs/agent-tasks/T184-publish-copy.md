# T184: clean publish copy, verified (lane A)

Start with `git merge main`. Edit files only with Edit and Write. Local only: **no remote, no push, no deploy, no load test, no Lighthouse, nothing on the demo server.**

1. Build the copy of current `main` in a new directory `D:/dev/gannar-publish-T184` with `node scripts/prepare-publish.ts --out D:/dev/gannar-publish-T184` (read `docs/publish-check.md` first; keep the author of the commits as it is, that is the owner's decision).
2. In the copy: the removed material is absent from the whole history; no secret, token or private key in any commit (scan the history, not only the tree; do not print a value if you find one); `node scripts/check-links.ts` has no broken link; `scripts\pnpm.cmd install --frozen-lockfile`, `-r typecheck`, `-r lint`, `-r test` and the web and API images build. Save each run with `node scripts/evidence.ts T184 <name> -- <command>` from your worktree. Fix in the repo (not in the copy) what fails, then rebuild the copy.
3. Read the copy as a stranger would and update `docs/publish-check.md`: what is still visible (personal names, e-mail, LAN addresses, host and user names, mentions of other candidates or of files that were removed), with file paths, and which points need the owner's decision. Do not remove anything the check does not already flag.

Leave the copy on disk and report its path. Only you edit `docs/publish-check.md` and `scripts/prepare-publish.ts`; another agent is editing the README and the other documents.
