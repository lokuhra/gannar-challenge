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

## Handoff 2026-12-21 (supervisor), to resume in a new session

State: `main` has T171 (UI fixes), T173 (replica warm-up, pool keeps idle connections, lighter request log, Caddy keepalive) merged; the server runs `e6ff429` (not yet T171/T173). Measurements: D183 (T157 not adopted), D184, D186 (T173: 3 of 3 against main 1 of 3). Score in `docs/self-check.md`: 83, estimate 84 with T173 once deployed and re-measured.

In flight: agente 1 does **T173b** (pool TCP keepalive + warm-up error-path test; task file `docs/agent-tasks/T173b-pool-keepalive.md`). Agente 2 is idle.

Next, in order:
1. When agente 1 reports T173b: merge `loop-a/phase-0` (conflicts in `docs/decisions.md` and `docs/ai-log.md`: keep both sides, `sed -i -E '/^(<<<<<<< .*|=======|>>>>>>> .*)$/d'`, check no marker is left BEFORE `git add`), run the full check (`node scripts/evidence.ts T173b main-merge-check -- "scripts\pnpm.cmd install --frozen-lockfile && scripts\pnpm.cmd -r typecheck && scripts\pnpm.cmd -r lint && scripts\pnpm.cmd -r test"`).
2. Ask the owner for the OK and redeploy `main` (`node scripts/evidence.ts T175 redeploy-bosgame-<sha> -- "node scripts/deploy-bosgame.ts --server sauron@192.168.1.51 --ref <sha> --public-url https://gannar.sealwise.org"`), then review-traffic, verify-deployed (`--skip-daily` optional), the deployed UI check and the live floor by hand.
3. Quiet-PC measurement with the generator on BOSGAME: scratchpad script `remote-gen.sh <rate> <duration>` (stack on the PC, k6 on BOSGAME through a reverse ssh tunnel, k6 limited to 3 CPUs). The owner allowed pausing other services on BOSGAME (`docker pause`, never the gannar-challenge project, resume and verify afterwards) only if they show real CPU use. Compare 1,000 and 1,200 req/s against the local runs.
4. Optional: T156 (CPU limits of the prod compose, throwaway copy on BOSGAME, project gannar-stack, port 18080) and the hot-table fillfactor/autovacuum proposal of T173 (migration: red-first, independent review).
5. Re-judge `docs/self-check.md` only with new evidence.

Owner only: the 3-day deadline against their own clock, publish-check P1 to P8 (including the author e-mail) and the OK to create the public repository and push, the video (`docs/video-script.md`, draft in `docs/video/`), sending the provider key to the reviewers.

T176 done (D188). The containers stopped on BOSGAME for the measurement (otherproject, caddy, media-services with flaresolverr and jellyfin) were started again on 2026-12-21 and checked running; the temporary list on the host was deleted.

Pending, not now (owner, 2026-12-21): measure 1,050 req/s instead of 1,200, same setup as T176 (service on the developer PC, k6 on BOSGAME), 5 minutes, 3 runs, money reconciliation after each. It needs a quiet PC and the owner's go: ask before starting, and before stopping anything on BOSGAME.
