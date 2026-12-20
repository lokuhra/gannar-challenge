# Plan to close what the brief leaves open (2026-12-20)

From `docs/brief-compliance.md`. Only what the assistant can do; the owner's items are at the end. Nothing here publishes, deploys or touches the demo server without the owner's explicit OK.

| Id | Lane | What | Closes | Done when | Needs the owner |
|---|---|---|---|---|---|
| T153 | S | Publish copy in a throwaway clone: script that removes from the whole history what `docs/publish-check.md` P1 to P8 flags (third-party screenshots and icons, the PDF, `.claude/skills` except ours, host and user names, work e-mail as author) with `git filter-branch`, then checks the clone builds, passes tests and keeps the commit history readable | Public repository | Clone with clean history, `scripts/publish-check` finds nothing, tests green, report of what was removed | The choices for P2 and P7 and the OK to create the remote and push (the push is never done without it) |
| T154 | S | Draft video: Playwright records the four scenes of the brief (bet from the front, simulator activity, rejection with intact balance, back office explaining the level) against the demo, plus the script with the final figures | Video | A silent draft under 5 minutes and a script to narrate over it | The owner narrates and records the final one (or accepts the draft) |
| T155 | A | Test whether WAL-triggered checkpoints explain the 3 to 6 second stalls at 1,200 req/s: `max_wal_size` 4 GB against 16 GB, 5 minutes, two runs each, quiet PC. Config only, `synchronous_commit` and `fsync` unchanged | 1,200 req/s edge | A measured yes or no, in `docs/decisions.md` | Quiet PC for about 40 minutes |
| T156 | A+S | Capacity of the public URL: the demo host sustains 200 to 300 req/s and reviewers will generate traffic against it. Look at the CPU limits in `infra/prod/docker-compose.yml` (API 1.0, PostgreSQL 2.0 on a 4-core, 8-thread host), then measure a throwaway copy on the host as in T128 and keep what helps; check that overload only ever answers 503 `Retry-After` | p99 on the URL | Figures on the host for the same load as the PC, or the limit stated in the README | OK to use the host for a throwaway copy |
| T157 | A | `hot-event` fails `dropped_iterations` (123 against 60): hold expiry competes with reserves (D158). Try an expirer that backs off while requests queue (fails closed: holds stay longer). Money code: independent review before merge | One failing threshold | The scenario passes in two runs or the limit is documented | Quiet PC |
| T158 | S | Re-judge `docs/self-check.md` score with the final evidence; refresh README top table and `docs/brief-compliance.md` after T153 to T157 | Honest score | Documents agree with the evidence | None |
| - | - | AWS deployment (optional in the brief) | Not planned | It costs money and the brief does not ask for it; the diagram and the cost estimate are delivered | Only if the owner wants it |

Order: T153 and T154 first (they do not need the PC and carry the two open deliverables), T155 and T157 together in one quiet-PC session, T156 after the owner's OK, T158 last.

## Only the owner can do

1. Check the 3-day deadline against the clock (the brief is dated 2026-12-17).
2. Decide P1 to P8 and say yes to creating the public remote and pushing.
3. Record the video, after the last deploy.
4. Send the provider key to the reviewers with the delivery.
