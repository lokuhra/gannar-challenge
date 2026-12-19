# T107 + T108 (lane A): more live matches, then more goals (owner request 2026-12-19)

First `git merge main`. Containers allowed (check `docker ps`); no public URL. Lane B is changing the header, menu, balance combo and loading screen: do not touch those files. Deliver two commits.

## T107: more matches in play
Today about one match is live at a time (one kickoff every 30 real minutes, 30-minute matches). Acceptance:
- At any moment at least 6 matches are in play (different leagues), at varied minutes (some in 1H, some at half time, some in 2H), and the upcoming list stays full.
- The same team does not play twice within the same 12 hours (the T67 complaint must not come back); add fixtures or team pools if needed.
- Money safety, as in the T67 change: bets open at deploy time are decided on the outcome they were placed on (an equivalent of `prefixture_bets`, tested on a database that already holds open bets), `demo_event_instance` in SQL and TypeScript stay at parity (test), closed_events and event liability behave per instance, the catalogue check of the BFF accepts exactly the new set, the list endpoint stays fast (measure it; it is polled every 5 s).
- Write first what changes in the schedule and migrations (decision, next free D) and keep it the smallest change that meets the above.

## T108: more goals
Live and upcoming matches produce more goals (target a mean around 4 per match, with most matches having at least one goal in the second half), with odds consistent with the new mean (no value bet for the player: a test on the implied margin per market over many seeds). Existing bets keep the outcome they were placed on (same upgrade safety as above; one migration set is fine for both if they deploy together).

Both: TDD with red runs saved, full `scripts\pnpm.cmd -r test`, typecheck, `-r lint`, check-quality, the upgrade test with data, crash-mid-batch and smoke-prod; `down -v`; COMMIT and report, listing risks. An independent review follows before merge. Edit files only with Edit and Write.
