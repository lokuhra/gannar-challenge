# AI usage

> Spanish version: [AI.es.md](AI.es.md)

Required deliverable (CA-15), written for the reviewers. It says how AI was used, what was delegated and what the owner decided, where the AI was wrong and what caught it, and what the AI work does not prove. Facts and links only. The entry written after each task (asked, kept, discarded, verified, with its evidence files) is in [`docs/ai-log.md`](docs/ai-log.md); every decision, with the alternatives discarded, is in [`docs/decisions.md`](docs/decisions.md).

## Tools

- **Claude Code** wrote almost all of the code, tests, diagrams and documents. Models: Claude Opus for the supervisor and for the tasks where a bug is disqualifying (money, idempotency, concurrency, crash durability, risk rules, auth, tuning, AWS design); Claude Sonnet for the rest. The model is in each commit trailer and in each log entry.
- **Skills** for NestJS, Fastify, PostgreSQL, React, k6, diagrams, TDD and review, listed in [`CLAUDE.md`](CLAUDE.md) and pinned in `skills-lock.json`.
- **Checks the agents ran:** Vitest, Playwright with axe, k6 in a pinned image, react-doctor, nestjs-doctor, Redocly, mermaid-cli, `pnpm audit`, the public AWS price list.

## How the work was organised

Three kinds of session ([`conventions/10`](conventions/10-loop-and-autonomy.md), [`conventions/12`](conventions/12-models-and-orchestration.md), D011, D013, D014, D017):

- **Supervisor** on `main`: turned the brief into specs ([`specs/`](specs/)), the frozen OpenAPI contract and a two-lane plan ([`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md)); sent one task at a time to each lane; read evidence files and diffs; merged; reported each finished ticket to the owner.
- **Two coding loops**, each in its own git worktree: **lane A** (backend, database, load tests, infrastructure) and **lane B** (web, simulator, UI, diagrams). Each loop is a fresh session per task that follows [`PROMPT.md`](PROMPT.md). Where a bug would be disqualifying, the lane session delegated the whole task to one Opus subagent and then re-ran the verification itself.
- **Spec-driven:** every task points at an acceptance criterion (CA-n) of a spec. A gap in a spec is decided by the agent, written in `docs/decisions.md`, and the spec is changed in the same commit.
- **TDD with saved evidence** ([`conventions/13`](conventions/13-tdd.md), D015): the failing run is saved before the passing one in [`docs/test-evidence/`](docs/test-evidence/). For races and crashes a naive implementation is also run to show the test can fail. At commit `1b6cd02`: 747 commits and 2,608 files under `docs/test-evidence/`, 787 of them named as red or failed runs, kept on purpose.
- **Independent reviews with a fresh context**, each real finding turned into a test-first task (table below).

## What was delegated and what the owner decided

**Owner decisions** (requirements, stack, deploy target and working rules; not the agents' call):

- The requirements, the stack, the deploy target (D004), the bilingual README, the TDD rule, the lane organisation and the token budget (D011, D013, D015, D016, D017).
- The UI reference screens (GANNAR identity) and later product requests seen on the running site: the live demo matches with a 30-minute accelerated clock (D146), the player login without sign-up (D924), the sportsbook-style lists.
- What not to do without permission: push, deploy, publish, run the JS toolchain on the host, load the public URL (D152: the public load run is the owner's to start).
- The owner reviewed the running product and sent the findings that became tasks (for example the T67 and T68 screenshots).

**Delegated to the agents** (with the owner reviewing the result at the end, as the autonomous mode in `PROMPT.md` says):

- Every choice inside the specs: the risk signals, score and levels, the hard limits, the SQL design, idempotency, the tuning. All are in `docs/decisions.md` (more than 160 numbered decisions) with the discarded options.
- The code, tests, diagrams and the AWS design and cost.
- The reviews of the agents' own work, done by separate sessions with a fresh context.

## Where the AI was wrong, and what caught it

These are findings, not a claim that the final system has none. The first three are the most instructive.

| Mistake | How it was caught | What changed |
|---|---|---|
| **T67 review H1.** The new fixture schedule (D146) changed the instance of a demo match from a 90-minute window to a fixture window. A bet open at the deploy had been priced on the old instance, and its results and its closing of the event would have followed the new schedule. | The review of the T67 branch before merge and deploy; the plan keeps the conditions under "Before merge and deploy" ([`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md), T67). The record of the review's findings and of what was done about each is in [`docs/review-T67-record.md`](docs/review-T67-record.md); the plan keeps the conditions and D146. | Open `LM-` bets are marked in `prefixture_bets` and keep their old instance (D146); migrations renumbered above what production applied; the deploy stops the old replicas before migrating. Red run first (8 failures), then a parity test of the SQL match minute against `clockAt`. A second review of everything that reaches production, [`docs/diff-review-83900ef-main.md`](docs/diff-review-83900ef-main.md), found no High and added a test that upgrades a database holding data ([`20261219T0451-review-83900ef-prod-upgrade-data-pass.txt`](docs/test-evidence/20261219T0451-review-83900ef-prod-upgrade-data-pass.txt)). |
| **T76, a false alarm.** The public load run from the owner PC showed `401` on every second iteration of bet and my-bets. It looked like a session bug in the product. | Reading the script and the BFF code instead of changing the BFF: k6 empties each virtual user's cookie jar at the start of every iteration, while the script's `signedIn` flag lived across iterations. A browser keeps its cookie. | The script sets `noCookiesReset: true` (D155). No product code changed. The first run from the owner PC is kept as [`T61-public-load-from-owner-pc-FAIL`](docs/test-evidence/20261219T0522-T61-public-load-from-owner-pc-FAIL.txt); the re-run passed ([`T61-public-load-from-owner-pc-2-pass`](docs/test-evidence/20261219T0537-T61-public-load-from-owner-pc-2-pass.txt)), followed by a clean production reconciliation (commit `1861c70`). |
| **T59 probe, a wrong measurement.** The public latency probe reported the `bet` route as fast, but every one of its 605 bet requests had answered `400`: it measured a refusal, not a bet. | Reading the status line of the saved run, [`20261219T0518-T59-latency-public-before-FAIL.txt`](docs/test-evidence/20261219T0518-T59-latency-public-before-FAIL.txt) (`"bet 400":605`, `decisions: {"undefined":605}`). | T75: the probe lists a match that is still upcoming, reads it fresh, and places a real bet with a new key each time; a red unit test came first ([`T75-latency-probe-red-FAIL`](docs/test-evidence/20261219T0519-T75-latency-probe-red-FAIL.txt)). The same run also showed that the slow requests were new connections (`wallet`, p99 over 300 ms), not our origin (origin p99 under 60 ms), so no speculative code change was made (D148). With the fixed probe, bet, settle and wallet are under 300 ms from the demo server through Cloudflare (settle on only 5 samples); from the owner's PC the bet p99 was 305 ms (T59). |
| The API's own reconciliation said OK while 613 bets were paid twice (T15 crash run) | The test compares against what the provider expects, two-sided, not against the API's verdict ([`T15 red`](docs/test-evidence/20261218T1113-T15-crash-mid-batch-red-FAIL.txt)) | Test widened; the fix was then proven by the green run |
| The player web server let any visitor move any player's money (T40, H1 of that review) | Security review (D913) | Signed per-visitor player session; the server decides payout and result (T40b) |
| The API connected to the database as its owner; a very long accumulator answered `500`; a dead-lettered key answered `202` forever; the spec's claim about level lag was wrong | Phase reviews at T40 (D124, D123, D120, D121) | Fixed test-first (T40a) |
| The login limit could be passed with parallel requests (20 wrong passwords verified against a limit of 5) | [`docs/security-review.md`](docs/security-review.md), reproduced by a failing test first (D149) | Count before verifying; [`red`](docs/test-evidence/20261219T0303-T40-login-burst-red-FAIL.txt), [`green`](docs/test-evidence/20261219T0304-T40-login-burst-pass.txt) |
| The hourly demo reset could not restore the rules once the deploy set K = 8; the README said it did (F1). The deployed web player could place the same bet twice on a retry (F2). A refused result was not kept (F3). | The agent's own self-check written "as a reviewer who wants to fail us", [`docs/self-check.md`](docs/self-check.md). F1 was found by reading the code and the live active version, not by a test | D151, D930, D150, each with a red test first. The self-check's first estimate was 77/100 and the latest one is 84/100; both are by the author's side and likely optimistic |
| Lost replicas cost 20-27% of requests: the proxy retried POSTs with an empty body (T17) | Chaos test and the proxy log, not a guess (D119) | Proxy fixed; kill rate then set to what measures failover (700 req/s), and back to 1,000 req/s once the shed threshold was raised (D147) |
| The first full-rate run failed (reserve p99 1,113 ms); the first hypotheses about the tail were wrong (T18) | A sampler; four hypotheses rejected with data; the cause was the hold-expiry batch (D118) | Fixed the batch; pools and durability settings left alone |
| A simulator run against the real API passed without checking anything (T24a) | Reading the result: wallets came back inconclusive | Non-vacuous assertions |
| The bet page could place at a price the player had not seen; a retried bet could be placed twice | Using the live UI and the reviews (D929, D930) | Price guard at the BFF and a key per attempt |
| Time-dependent tests: real-API flows took matches the T67 schedule had already finished | The full check of T62 ([`T62-cost-full-FAIL`](docs/test-evidence/20261219T0300-T62-cost-full-FAIL.txt)) and `docs/e2e-live-list-findings.md` | Tests pick a match by phase; no product change |
| The p99 of 76 public samples looked like a latency problem | Reading the old result: the p99 was one request (D148) | A measurement that splits edge, tunnel and origin came before any code change |
| The new live odds floor (T164) was erased by the hourly demo reset an hour after being published | An independent review with a fresh context returned NO-GO ([`T164b`](docs/agent-tasks/T164b-reset-keeps-floor.md)) | The reset keeps the live floor; red first ([`T164b-red`](docs/test-evidence/20261221T0020-T164b-red-FAIL.txt)) |
| The fix kept **any** higher floor, so a visitor with the public operator password could set 500.00 and shut live betting for good | A second independent review returned NO-GO ([`T164c`](docs/agent-tasks/T164c-cap-the-kept-floor.md)) | The reset keeps at most the policy 1.05 ([`red`](docs/test-evidence/20261221T0033-T164c-floor-cap-red-FAIL.txt), [`green`](docs/test-evidence/20261221T0034-T164c-floor-cap-green-pass.txt), D182) |
| The first failover run on the server reported wrong balances in all the wallets it listed: the test script counted 144 expired holds as charged | A read-only SQL check of the server's ledger before believing either side: 3,872 holds, 3,728 debits, 144 releases, no bet debited twice, 40 of 40 wallets right ([`run 3`](docs/test-evidence/20261221T0045-T159-failover-deployed-run3-script-accounting-FAIL.txt)) | The script's accounting was fixed and the run repeated ([`run 4`](docs/test-evidence/20261221T0037-T159-failover-deployed-run4-pass.txt)); the server was not changed |

## Answers discarded

| Proposed or first tried | Why it was discarded |
|---|---|
| Redis locks or in-memory queues for money | A second source of truth, lost on a crash (D007) |
| Parking an early settle until its debit arrives | A bet could stay pending forever; implicit debit instead (D008) |
| Trusting the API's own reconciliation in the crash test | See the table above (D116) |
| Tuning pools and PostgreSQL, relaxing durability, for the p99 of 1.1 s | Measured and rejected; the cause was the hold-expiry batch (D118) |
| Moving the decision row out of the wallet lock | Faster, but decision and money would no longer commit together |
| `DB_POOL_MAX` changes and WAL warm-up to fix failover p99 | Inside the run-to-run spread; the target is reported as not met (D147) |
| Changing code for the public p99 from 76 samples | The p99 was a single request; measure first (D148) |
| Logging in on every iteration of the public load script | It hides the cookie jar bug and spends the per-address login limit (D155) |
| Editing the already reviewed fixture migration for T67 | A second migration was added instead; both were renumbered above what production applied |

## Prompts and method summary

Prompts were short and lived in files, not in chat.

- **A standing prompt in a file** ([`PROMPT.md`](PROMPT.md)): "take the first unchecked task of your lane", "write the test of the acceptance criterion first and save its failing run", "never tick anything that is red", "decide with the safest simple option, record it, and continue". The supervisor's per-task message names the task and the limits of the moment (for example "single test files and typecheck only, the supervisor is measuring on this machine").
- **Hard prohibitions stated once:** no push or deploy without permission, the JS toolchain only in a container, never weaken a test or a money rule.
- **"Show it against a naive implementation"** for every race and crash. This found more than any instruction to "be careful": the naive reds are saved next to the green runs.
- **"Write it as a reviewer who wants to fail us"** for the self-check and **fresh-context reviews** for security, diff and spec; the reviewer is not told what the author believes.
- **Measure before tuning:** sampler first, hypotheses rejected with data (T18, T58, T59).
- **Convention files over memory:** a rule from the owner becomes a file in `conventions/` and a line in `CLAUDE.md`.

Literal prompts that worked, quoted as written. All the per-task ones are in [`docs/agent-tasks/`](docs/agent-tasks/).

> **TDD (`conventions/13-tdd.md`):** write the test of the acceptance criterion first and save its failing run (`node scripts/evidence.ts <task> <name>-red -- <command>`), then write the minimum code to pass, then refactor.

From [`PROMPT.md`](PROMPT.md), every task.

> Run `git merge main` first. Act as a strict GANNAR reviewer who wants to fail us.

From [`T114`](docs/agent-tasks/T114-brief-audit.md), the audit of the delivery against the brief.

> Production runs commit 4dac5b4. Run `git merge main` first, then review `git diff 4dac5b4..main` (product and infra code, not evidence files) as an attacker and as a strict reviewer, with fresh eyes, including your own work.

From [`T122`](docs/agent-tasks/T122-predeploy-review.md), the review before a deploy.

> Red test first: reproduce it deterministically against Postgres (hold one transaction open) for settle and cancel. If it cannot happen, say why and stop.

From [`T129`](docs/agent-tasks/T129-reserve-id-lock.md), a race read in the code and not yet reproduced.

> If `hot-event` (dropped_iterations) or replica-down fails, find the cause from measurements and fix it in your folders (red test first; never weaken money, locking, idempotency or durability), then run again. If it cannot be fixed, document why with numbers.

From [`T125`](docs/agent-tasks/T125-k6-current-code.md), the load and chaos run.

## How each thing was verified

- **By tests, saved:** the last full workspace run is 1,724 tests passing, with typecheck and lint ([`20261221T1105-T182-main-merge-check-pass.txt`](docs/test-evidence/20261221T1105-T182-main-merge-check-pass.txt)); the latest saved quality gates are [`20261221T1106-T182-quality-doctors-pass.txt`](docs/test-evidence/20261221T1106-T182-quality-doctors-pass.txt).
- **By load, chaos and crash runs, saved:** the full-rate k6 suite (latest [`20261220T1939-T150-suite-1000-FAIL.txt`](docs/test-evidence/20261220T1939-T150-suite-1000-FAIL.txt), only `hot-event` fails, plus two 1,200 req/s runs, one [`passing`](docs/test-evidence/20261220T1930-T150-official-1200-b-pass.txt) and one [`failing`](docs/test-evidence/20261220T1924-T150-official-1200-a-FAIL.txt); no suite has passed in one go, see the README), six runs with k6 on a second machine (D188: 1,000 req/s 3 of 3, 1,200 req/s 0 of 3, `docs/test-evidence/*T176-remote-*`), the 20,000-result crash run with its naive red (T15), chaos under load with its naive red (T17), and the public run from the owner PC ([`docs/public-load-test.md`](docs/public-load-test.md)).
- **By review:** [`docs/security-review.md`](docs/security-review.md) (T40: one Medium fixed; of the Lows, S2, S3 and S5-S8 fixed, S9 partly, S4 accepted), [`docs/diff-review-83900ef-main.md`](docs/diff-review-83900ef-main.md) (no High; M1 fixed, M2-M4 and L1-L2 not changed), [`docs/self-check.md`](docs/self-check.md).
- **By the supervisor:** evidence files and the risky part of each diff before merging.
- **By the owner:** the running product and the requirements above.

## Limits of the AI work

- **The agents grade their own work in part.** The self-check and its 84/100 are written by the author's side. The reviews were separate sessions of the same model family, with no human security reviewer and no scanner beyond `pnpm audit --prod`; nothing was attacked on the deployed system.
- **Not verified by a human or a test:** the es and pt texts by a native speaker; the `.drawio` file was checked as XML and through its exports, never opened in draw.io; the AWS design and its cost are not deployed or load tested; a host power loss; GitHub Actions CI has not run (no remote at the time of the self-check).
- **Performance claims are bounded.** On a quiet developer PC, 1,000 req/s for 5 min passes every threshold in the latest runs (reserve p99 90.8 ms on 2026-12-20; 3 of 3 with k6 on a second machine on 2026-12-21, D188) and failed in some earlier ones; at 1,200 req/s one run passes (89.9 ms) and another fails (307.1 ms and dropped iterations, no server error), and 0 of 3 pass from the second machine; in the latest full suite `hot-event` fails its dropped-iterations limit, and 1,500 req/s fails (older code). The suite, chaos and crash runs were not repeated after the warm-up and keepalive changes (D185, D187). The demo host (4 cores) sustains only about 200 req/s and fails at 400 (deployed code, k6 on the PC, D191). Earlier runs of the same day failed in different scenarios, and the cause of those short stalls was not identified. Money reconciled after every run that reached reconciliation. The replica-down target was met in the latest chaos runs and missed before them, so it is not shown to always hold (D147). Public latency passes from the demo server (settle on 5 samples), not from the owner's PC (bet p99 305 ms, settle not measured there). Provider traffic through the public URL at about 108 req/s for 180 s answered with p99 140 ms and no 5xx (T61, source on the same public IP as the server). The load generator shared the machine with the system under test.
- **Risk thresholds have no real data behind them:** they are tuned against our own simulator profiles. [`docs/risk-justification.md`](docs/risk-justification.md) measures them over many seeds: 19% of casual simulated players reach MEDIUM in 15 minutes (more in longer sessions, D165) and 87% of high rollers.
- **Open review findings:** in the security review, S4 (accepted) and S9 (database dumps are private but not encrypted); in the diff review, M2-M4 and L1-L2 (no money rule among them).
- **The log is a record of its moment.** Counts in an old entry of `docs/ai-log.md` belong to that task. When the log and the code disagree, the code and the saved runs win.
