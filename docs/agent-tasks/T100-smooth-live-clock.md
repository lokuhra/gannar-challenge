# T100 (lane B): the live match clock must run smoothly (owner report 2026-12-19: "it changes every 4 s")

First `git merge main`. Containers allowed (check `docker ps`). Do not call the public URL.

Causes (supervisor reading of `apps/web/features/sportsbook/match-clock.tsx`, `use-now.ts`, `model.ts` `matchClock`): the clock repaints every 1000 ms while the match advances `MATCH_CLOCK_SPEED` = 10/3 match seconds per real second, so digits jump 3-4 s; and elapsed time is `Date.now() - asOf` (browser clock against server clock), so a skewed browser clock freezes it at the server value until the next 5 s poll, and `now` older than a fresh `asOf` stalls it too.

Acceptance:
- While running, the clock repaints often enough to show every match second (about 1000 / MATCH_CLOCK_SPEED ms), only while a live, running match is on screen and the tab is visible.
- The advance is measured on the client's own clock from when that server state (`asOf`) was received, so the browser's wall-clock skew does not matter (test with a browser clock 60 s behind and ahead).
- It never goes backwards within the same phase when a poll arrives (small network jitter), and still follows the server across HT / 2H / FT and caps at the end of the half.
- The same component keeps working in the list rows and the event page; no hydration warning.
TDD with fake timers, red run saved first. Then web tests, typecheck, `-r lint`, e2e for the touched pages, `node scripts/check-quality.ts`, save evidence, COMMIT and report. Edit files only with Edit and Write.
