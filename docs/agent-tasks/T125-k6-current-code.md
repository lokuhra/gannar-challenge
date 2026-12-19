# T125 (lane A): full-rate load and chaos on the current code (T60, T58)

Run `git merge main` first. The machine is yours: no other lane is running anything.

1. Run the whole k6 suite at full rate and the chaos scripts on the local production-like stack, on the current code, and save every run, failures included. Never lower a threshold or a rate.
2. If `hot-event` (dropped_iterations) or replica-down fails, find the cause from measurements and fix it in your folders (red test first; never weaken money, locking, idempotency or durability), then run again. If it cannot be fixed, document why with numbers.
3. Update the figures that docs/self-check.md, both READMEs and docs/test-evidence/INDEX.md quote. Root lint must pass.
4. Save runs with `node scripts/evidence.ts T125 <name> -- <command>`, commit on your branch and report. Edit files only with Edit and Write.
