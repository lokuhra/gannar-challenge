# T141 (lane B): documents and history after the accumulator (T136 is under review; do not change its money path unless the supervisor sends findings)

1. README.md and README.es.md say the demo front places single bets only: describe the accumulator (up to 3, different matches, server checks per leg; the provider API takes more). Check specs/ and docs/self-check.md for the same stale statement. Keep the two READMEs equivalent.
2. History shows match ids for accumulator legs: show team names, as singles do, if it can be done in apps/web without touching apps/api or contracts (red test first). Bets placed before keep working.

Web tests, typecheck, root lint; web e2e of the slip and history. Save runs with `node scripts/evidence.ts T141 <name> -- <command>`, commit on your branch and report. Edit files only with Edit and Write.
