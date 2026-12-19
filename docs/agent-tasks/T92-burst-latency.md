# T92 (lane A): why same-player-burst p99 went from 174 ms to 1,609 ms

First `git merge main`. You may use containers and k6 now (nobody else is measuring); check `docker ps` first, and do not call the public URL.

In the T60 run the `same-player-burst` p99 was 1,609.5 ms; an earlier run had 174.5 ms (threshold 2 s). Run the scenario several times (at least 5 on current main, and at least 5 on the older commit of the earlier run in a separate worktree or checkout if that is cheap) to tell noise from a regression. If it is a regression, find the change and propose a fix with a failing test; do not change money rules, locks or thresholds without reporting first. Save every run as evidence and write the conclusion in the READMEs' "Known limits" sentence about it (replace "not investigated").
Also update the two stale references you reported: docs/reviewer-guide.md line ~52 and AI.md line ~85 still cite the 20261218T1500 k6 run.
Run `scripts\pnpm.cmd -r test`, typecheck and `-r lint`, stop the stack with `down -v`, COMMIT and report. Edit files only with Edit and Write.
