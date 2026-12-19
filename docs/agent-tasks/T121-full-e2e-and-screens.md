# T121 (lane B): full browser run of what will be deployed

Run `git merge main` first.

1. Run the whole web e2e suite and header-layout on the merged code (this is the pre-deploy check). Fix real defects (red test first); never weaken a test.
2. The e2e run rewrites committed screenshots of earlier tasks: make it write to a gitignored folder unless asked, so evidence stays as it was.
3. Refresh the screenshots that the reviewer documents point to (docs/reviewer-guide.md, README) with the current home, live tab, bet slip and back office, in a new T121-screens folder.
4. Save runs with `node scripts/evidence.ts T121 <name> -- <command>`, commit on your branch and report. Edit files only with Edit and Write.
