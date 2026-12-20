# T126 (lane A): write up the load results of the clean machine

Run `git merge main` first. Docs only: run no load, chaos or crash tests.

On 2026-12-20, same code as `db353d0`, after a Docker Desktop restart and with desktop apps closed: `*-T125-reserve-after-docker-restart-pass`, `*-T125-hot-event-after-docker-restart-pass`, `*-T125-chaos-after-docker-restart-pass` (kill-replica, replica-down, restart-stack) pass. The whole suite in one go (`*-T125-k6-all-clean-machine-FAIL`) passes 4 of 5: hot-event fails only right after reserve-1000rps, whose never-debited holds expire while hot-event runs (D158; reconciliation OK, but 503s and p99 1675 ms). Earlier runs that day failed with the machine loaded (`*-T125-reserve-idle-machine-FAIL`, `*-T125-reserve-apps-closed-FAIL`, and yours).

Update README.md, README.es.md, AI.md if it quotes figures, docs/self-check.md (your estimate, with reason), docs/test-evidence/INDEX.md, docs/reviewer-guide.md, docs/video-script.md and docs/ca-traceability.md: quote these runs, keep every failed run visible, and state the expiry interaction as a limitation in plain words with what the AWS design or a code change would do about it. Do not tick T58 or T60 on one good run without saying so. Commit on your branch and report. Edit files only with Edit and Write.
