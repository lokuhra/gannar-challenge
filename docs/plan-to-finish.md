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
| T159 | S | Point-by-point check of the brief against the deployed server (owner request 2026-12-20): `scripts/verify-deployed.ts` (exposure, brief example, same-player concurrency, back office explainability, daily limit, expiry), failover on the host limited to compose project `gannar-challenge` (kill one API, one web, one cloudflared, SIGKILL PostgreSQL, restart all; probe traffic with own players, retry with same ids), moderate load on the public URL (100, 200, 300 req/s, 2 min each, own players), read-only UI checks, `docs/deployed-verification.md` | Money 25, infra 15, performance 15 | Every check saved as evidence; outage windows measured; reconciliation clean after each step; no public demo account used for betting | Redo the daily-limit section (small stakes, slower); Cloudflare "Always Use HTTPS" is the owner's |
| T161 | S | Rules history answered 500 on the deployed server (legacy audit row from the sharding script) | Back office | Fixed in d7cd7eb with a red-first test | Done; deployed in T162 (afd5ab5), history answers 200 |
| T162 | S | Redeploy of `afd5ab5` | Deploy | /health shows the commit, review-traffic 13/13, verify-deployed all pass except http redirect | Done |
| - | - | Status 2026-12-20: T154 done on `loop-b/phase-0` (11027cc), to review and merge; T157 on `perf/T157-expiry-backoff` has review GO on money, needs spec wording fix, crash-mid-batch evidence and a quiet-PC `hot-event` measurement; T153 clone built (628 commits), build/tests and README links still to verify | | | |
| T164 | A+S | Close the totals market when the outcome is almost certain: backend risk rule (reject with a reason when the side the bet takes is priced below a threshold on a decided line), not only the front. Red-first test, independent review, then deploy with OK | Risk 20 | Direct API bet at that price is rejected with a reason; front and simulator show the market closed | After T159 (owner: "hacé T164 después de las pruebas") |
| - | - | AWS deployment (optional in the brief) | Not planned | It costs money and the brief does not ask for it; the diagram and the cost estimate are delivered | Only if the owner wants it |

Order: T153 and T154 first (they do not need the PC and carry the two open deliverables), T155 and T157 together in one quiet-PC session, T156 after the owner's OK, T158 last.

## Only the owner can do

1. Check the 3-day deadline against the clock (the brief is dated 2026-12-17).
2. Decide P1 to P8 and say yes to creating the public remote and pushing.
3. Record the video, after the last deploy.
4. Send the provider key to the reviewers with the delivery.

## Pending (2026-12-21, supervisor)

The only current list; the tasks above are history. State: the server runs `85fe4b8`, score estimate 84 (`docs/self-check.md`), measurements up to D188. Both agents are idle. No push has been made.

Owner only (without these there is no delivery):
1. Check the 3-day deadline against their own clock (the brief is dated 2026-12-17).
2. Publish-check P1 to P8 (includes the author e-mail in the commits) and the OK to create the public repository and push.
3. Record the video (`docs/video-script.md`, draft in `docs/video/`).
4. Send the provider key to the reviewers.
5. Keep the demo host on until the review.

Supervisor, when the owner says so:
1. Rebuild the clean publish copy with current `main` (`node scripts/prepare-publish.ts`) and check links and build. Local only.
2. Done (D190): 1,050 req/s passes 3 of 3. BOSGAME: every non-gannar container is stopped for the measurements; list in `~/gannar-paused-for-test.txt` on the host; start them with `docker start $(cat ~/gannar-paused-for-test.txt)` and delete the file.
3. Measure what the demo host sustains on the current commit, k6 on the developer PC. The saved figure (200 to 300 req/s) is from an older commit and reviewers send traffic to that host.

Optional, low value:
- T156: CPU limits of the production compose (throwaway copy on BOSGAME).
- Hot-table fillfactor and autovacuum (migration: red first, independent review).
- Back office player detail: the "effective limits" table labels limits with rejection sentences.

- Lighthouse loop: `docs/agent-tasks/T179-lighthouse.md` (lane B): done, merged and deployed (T181). T177 (`/docs` Swagger UI, `/openapi.yaml`, meta description) is deployed (T180).
