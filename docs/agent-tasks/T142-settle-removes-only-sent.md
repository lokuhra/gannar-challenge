# T142 (lane B): findings of the review of T136 (verdict GO)

1. A bet accepted on the same group while "Finish" is in flight is removed from the store by `removeGroup(groupKey)` (`use-betting.ts`, useFinishMatch) without being settled: it stays DEBITED and the player can no longer settle it. Remove only the reserveIds whose tickets were sent. Red test first; singles and accumulators.
2. BFF tests for a retried accumulator (isSameBet / report), a live second leg and a locked second leg.

Web tests, typecheck, root lint, slip e2e. Save runs with `node scripts/evidence.ts T142 <name> -- <command>`, commit on your branch and report. Edit files only with Edit and Write.
