# T124 (lane B): a slip left open must not bet on another fixture (F1 of docs/predeploy-review.md)

Run `git merge main` first. This blocks the deploy.

A pick kept in an open tab can be placed on another instance of the match (equal odds, home and away swapped) while the slip still shows the old name. Keep `startsAt` with each pick; when the loaded match has another kickoff, drop the pick or ask the player again (translated en/es/pt). Also check the BFF: the server must not accept a pick for an instance other than the one the player saw, not only the browser. Red test first. Run the specs of the slip and placing a bet in e2e.

Save runs with `node scripts/evidence.ts T124 <name> -- <command>`, commit on your branch and report. Edit files only with Edit and Write.
