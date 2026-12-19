# T111 (lane B): the web on the new schedule

Lane A's T107-T110 is now in main (240 slots, about ten matches in play, about four goals a match). Run `git merge main` first.

1. Run the whole web e2e and the header-layout e2e against the merged code. Fix whatever assumed the old schedule (one live match, 144 slots, 3 days). A real product defect is fixed in the product (red test first), never by weakening the test. Look at the home page, the live tab and the history with ten live matches at 1280 and 390 px, and fix what breaks.
2. Red test first: at 390 px the demo banner wraps to two lines and about 8 px of the loading screen are hidden under the header. Fix it.
3. Save every run with `node scripts/evidence.ts T111 <name> -- <command>`, commit on your branch and report. Do not edit AI.md or the figures in docs/specs about the schedule: lane A has that (T112). Edit files only with Edit and Write.
