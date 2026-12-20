# T151 (lane A): documents with the figures of the final code

Run `git merge main` first. Main now has T148 (decision counter) and not T147 (D180). Update every place T144 wrote figures (README.md, README.es.md, AI.md, self-check, CA traceability, reviewer guide, evidence index, video script and checklist) with the runs of *-T150-* and their `*-T16-*.md` files. Read every figure from the evidence.

- 1,000 req/s for 5 minutes: all thresholds pass.
- 1,200 req/s for 5 minutes: say both runs: one passes every threshold, the other fails reserve p99 (307 ms) and dropped_iterations with no server error. Do not present 1,200 as a sure pass; the earlier pass on an older commit may be mentioned only as such.
- hot-event still fails dropped_iterations; chaos passes (restart errors while down, nothing lost or duplicated).
- 1,500 req/s: still fails; T145/T147 experiments, their gain and why they are not in main (D176, D180); settings comparison (D177). Keep it short.

Root lint and root test. Commit on your branch and report. Edit files only with Edit and Write.
