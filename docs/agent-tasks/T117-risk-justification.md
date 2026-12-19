# T117 (lane A): justify the risk model with numbers

Run `git merge main` first. docs/self-check.md scores "risk detection, rules, levels" 16/20: thresholds have a one-line reason each, no expected-loss figure, and only 1 of 6 casual simulated players reaches MEDIUM.

1. For every threshold and weight: what it protects against, the number behind it, what it costs a legitimate player, and what breaks if it is higher or lower. Back it with reproducible computations from a dependency-free or in-container script (worst-case house loss per event, per player and per day under the limits at each level; simulator runs per profile with detection and false-positive rates over many seeds). State plainly that the data is simulated.
2. Explain the casual-player hit: is it a false positive worth fixing? If a default changes, it is a rule change with a red test first and a decision number; never loosen a hard limit.
3. Put it where a reviewer finds it (specs/002 or a linked doc, short summary in both READMEs). Also fix the AI.md lines that still say S3 is only accepted (the simulator cooldown closes it).
4. Lane B is running the web e2e: no benchmarks, k6 or crash tests. Save runs with `node scripts/evidence.ts T117 <name> -- <command>`, commit on your branch and report. Edit files only with Edit and Write.
