# Betting risk wallet - GANNAR technical challenge

> Spanish version: [README.es.md](README.es.md)

A service that decides in real time whether to accept a sports bet, caps how much the house can lose, and keeps simulated balances consistent under load, retries, out-of-order results and crashes. It is designed for 1,000 requests per second; what was measured, and what did not pass, is under [Measured performance](#measured-performance-15-points). It includes a player front, an activity simulator and a back office in GANNAR's visual identity.

**Public URLs:** player front <https://gannar.sealwise.org> and back office <https://gannar-backoffice.sealwise.org> (two hostnames on one Cloudflare Tunnel, D914, D916).

The history was rewritten for publication, so commit hashes quoted in documents and evidence (and by `/health`) are those of the private repository. The deployed commit, `85fe4b8` in `/health`, is `949f477` here.

## Results at a glance

Measured on 2026-12-20 and 2026-12-21 with the stack on a quiet 16-core developer PC, and k6 on the same machine except where a row says otherwise. The service changed after the 2026-12-20 runs (replica warm-up, database keepalive; D185, D187): since then only the 1,000 and 1,200 req/s mixed scenario was run again, not the full suite, chaos or crash runs. Details and limits: [Measured performance](#measured-performance-15-points).

| Check | Result | Evidence |
|---|---|---|
| 1,000 req/s for 5 min | **all thresholds pass**: 995.7 req/s, reserve p99 90.8 ms | [run](docs/test-evidence/20261220T1930-T16-reserve-1000rps.md) |
| 1,200 req/s for 5 min | **not a sure pass**, two runs: one passes every threshold (reserve p99 89.9 ms), the other fails reserve p99 (307.1 ms) and `dropped_iterations`, with no server error | [pass](docs/test-evidence/20261220T1930-T150-official-1200-b-pass.txt), [fail](docs/test-evidence/20261220T1924-T150-official-1200-a-FAIL.txt) |
| 1,000 req/s after the warm-up change, three interleaved pairs (2026-12-21) | **changed code 3 of 3 pass, previous code 1 of 3** | D186 in [decisions](docs/decisions.md), [pass](docs/test-evidence/20261221T0301-T173-ab1000-cand-2-pass.txt), [previous code failing](docs/test-evidence/20261221T0255-T173-ab1000-main-1-FAIL.txt) |
| Same, k6 on a second machine (2026-12-21) | **1,000 req/s: 3 of 3 pass**; **1,200 req/s: 0 of 3** (dropped iterations; one run also reserve p99 and errors). Money reconciled after all six | D188 in [decisions](docs/decisions.md), `docs/test-evidence/*T176-remote-*` |
| Money after load | reconciled clean after every k6 scenario and chaos run | [suite](docs/test-evidence/20261220T1939-T150-suite-1000-FAIL.txt) |
| Replica kills at 880 req/s | 100% of requests succeed | [chaos](docs/test-evidence/20261220T1946-T150-chaos-pass.txt) |
| PostgreSQL and full-stack restart | clients see errors while it is down (27.6% of k6 requests); nothing lost or duplicated | [same run](docs/test-evidence/20261220T1946-T17-restart-stack-pass.md) |
| `hot-event` (every bet on one event) | latency and errors pass; **fails** `dropped_iterations` (123, limit 60) | [run](docs/test-evidence/20261220T1935-T16-hot-event.md) |
| 1,050 req/s for 5 min, k6 on a second machine | **3 of 3 pass**: about 1,045 req/s, reserve p99 80 to 134 ms, money reconciled | D190, [run 1](docs/test-evidence/20261221T1129-T186-remote-1050-1-pass.txt), [run 2](docs/test-evidence/20261221T1135-T186-remote-1050-2-pass.txt), [run 3](docs/test-evidence/20261221T1141-T186-remote-1050-3-pass.txt) |
| 1,500 req/s | **fails** (not re-run since; last runs before the decision counter of D179) | [runs](docs/test-evidence/20261220T1651-T147-ab-base-1-FAIL.txt) |
| Demo server (BOSGAME, 4 cores) | much slower than the PC: holds about 200 req/s (narrowly missed there) and fails at 400; money reconciled (D191) | [runs](docs/test-evidence/20261221T1152-T187-bosgame-capacity-lan-400-FAIL.txt) |

### On the deployed server

Against the public URLs, from the developer PC over the Internet, with players created for each run. Summary and every limit: [`docs/deployed-verification.md`](docs/deployed-verification.md). The deployed commit is `85fe4b8`; each row names the commit its run was made on, and the failover, 100 req/s and daily-limit runs were made on `afd5ab5`.

| Check | Result | Evidence |
|---|---|---|
| Provider traffic with money checks (`85fe4b8`) | 13 of 13 pass | [run](docs/test-evidence/20261221T1110-T183-review-traffic-85fe4b8-pass.txt) |
| The brief point by point (`85fe4b8`) | all pass | [run](docs/test-evidence/20261221T1113-T183-verify-deployed-85fe4b8-pass.txt) |
| Live odds floor 1.05 (`e6ff429`) | a live selection at 1.04 is rejected, at 1.05 accepted; pre-match at 1.04 accepted | [run](docs/test-evidence/20261221T0110-T169-live-floor-on-deployed-pass.txt) |
| Failover with traffic: one API, one web, one tunnel connector, all API replicas, PostgreSQL (SIGKILL), restart of every container | 4,092 bet cycles, 0 lost, 40 of 40 wallets exact; **an outage while every API replica or PostgreSQL is down**; killed containers had to be started again | [run](docs/test-evidence/20261221T0037-T159-failover-deployed-run4-pass.txt), [server-side SQL proof of the run before](docs/test-evidence/20261221T0045-T159-failover-deployed-run3-script-accounting-FAIL.txt) |
| 100 req/s for 120 s through the public URL | 13,000 requests, p99 47 ms, no 429 or 503, 836 wallets 0 mismatches | [run](docs/test-evidence/20261221T0038-T159-public-load-100rps-120s-pass.txt) |
| Daily net loss limit | stops at exactly 25,000.00 (`DAILY_LOSS_LIMIT`) | [run](docs/test-evidence/20261221T0043-T159-verify-deployed-daily-limit-pass.txt) |
| Front and back office on the public hosts, `en`, `es`, `pt` (`85fe4b8`) | 12 tests pass, 3 skipped (bet flows) | [run](docs/test-evidence/20261221T1114-T183-deployed-ui-85fe4b8-pass.txt) |

## Verify in 10 minutes

1. **Which version is running.** Open <https://gannar.sealwise.org/health>: it answers the commit of the deploy. Compare it with `git log -1` of this repository; this README describes the repository, and only a matching commit means the URL has everything described here.
2. **Money, by hand (3 min).** On the player front pick an odd, log in as `player1` (`player-demo`) and bet `10`: the stake is held at once. Bet `900`: rejected, with the reason, and the balance does not move.
3. **Risk, by hand (3 min).** In the back office (`operator` / `operator-demo`) open that rejected decision (every limit checked, score, signals, level, rule-set version), then publish a lower maximum stake in **Rules** and bet again.
4. **Load and consistency (2 min).** From **Overview** start the simulator for 30 s; it ends with the reconciliation of its own run (ledger against balances, no negative balance, nothing charged twice).
5. **Same checks from a terminal (2 min):** `node scripts/smoke-public.ts --url https://gannar.sealwise.org --backoffice-url https://gannar-backoffice.sealwise.org` (24 checks). k6 and the provider API need the provider key, which is sent privately.
6. **Provider traffic:** `curl` commands and `node scripts/review-traffic.ts` in the [Provider API walkthrough](docs/reviewer-guide.md#provider-api-walkthrough).

Credentials, limits you may hit and the proof for each rubric line: [`docs/reviewer-guide.md`](docs/reviewer-guide.md). What a skeptical reader would attack, and our answer: [`docs/self-check.md`](docs/self-check.md).

How to read this file: every number links to the saved run that produced it (`docs/test-evidence/`, runs written by `scripts/evidence.ts`; failed and red runs are kept next to the green ones). Anything not measured is listed under [Known limitations](#known-limitations).

| Map | |
|---|---|
| Specs and acceptance criteria | [`specs/`](specs/) ([001 requirements](specs/001-challenge-requirements.md), [002 risk](specs/002-risk-model.md), [003 wallet API](specs/003-wallet-api.md), [004 apps](specs/004-apps.md), [005 deploy and ops](specs/005-deploy-and-ops.md)) |
| API contract (frozen) | [`contracts/openapi.yaml`](contracts/openapi.yaml) |
| API explorer (Swagger UI) | `/docs` on the player host, and the raw contract at `/openapi.yaml` |
| Every decision, with alternatives discarded | [`docs/decisions.md`](docs/decisions.md) |
| Task plan and loop log | [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md) |
| How AI was used | [`AI.md`](AI.md) (summary), [`docs/ai-log.md`](docs/ai-log.md) (per task) |
| Signals per simulator profile (measured, with the weak spots) | [`docs/risk-signal-hits.md`](docs/risk-signal-hits.md) |
| Threat model and security review | [`docs/threat-model.md`](docs/threat-model.md), [`docs/security-review.md`](docs/security-review.md) |
| AWS monthly cost | [`docs/aws-cost.md`](docs/aws-cost.md) |
| Saved test, load and crash runs | [`docs/test-evidence/`](docs/test-evidence/), start with the [evidence index](docs/test-evidence/INDEX.md) (key runs per rubric category, including the failures) |
| Acceptance criteria to tests and runs | [`docs/ca-traceability.md`](docs/ca-traceability.md) (every CA of specs 001-005: test, saved run, honest status) |
| Demo video (3:34, narrated in Spanish) | [`docs/video/demo-es.mp4`](docs/video/demo-es.mp4); [script](docs/video-script.md) |

## Demo access

| What | Where |
|---|---|
| Player front (sportsbook, bet slip, simulated money) | <https://gannar.sealwise.org> |
| Back office (rules, levels, simulator, reconciliation) | <https://gannar-backoffice.sealwise.org> |
| Operator (can edit rules and override levels) | `operator` / `operator-demo` |
| Viewer (read only) | `viewer` / `viewer-demo` |
| Player (five fixed demo accounts, no sign-up) | `player1` ... `player5` / `player-demo` |

- The demo credentials are public on purpose (spec 004), so the operator can change global rules. **The rules and every player override are restored to the baseline every hour** by a job that publishes the baseline as a new, audited rule set version (D126). The deploy's event-liability shards (K = 8) stay, and so does an event cap that was raised, because the rule editor cannot lower it with shards (D151). Balances, ledger and decisions are never touched.
- **Two hosts, one deployment** (D914, D916): the player host serves only the player routes and the back office host only `/backoffice*`, the operator API and the simulator; a route of the other host is a bare `404`, and cookies are per host. Both are enforced in the app and in Caddy, and checked from outside by the public smoke (below).
- **Fixed demo players, no sign-up** (D924): anyone can browse matches and odds; picking an odd or placing a bet asks for a login as `player1`..`player5` (public password, simulated money, listed on the login page). The session is an HS256 JWT (`jose`, algorithm pinned, issuer, audience and expiry checked, 8 h) in a `__Host-` HttpOnly Secure SameSite=Lax cookie; logout revokes that token (by its `jti`), and `POST /api/player/logout-all` ends every session of the player. The BFF only lets a session act on its own player.
- Demo match outcomes are drawn under a server secret, so a visitor cannot compute the result of a match from its public id (D127).

## For reviewers: load against the public URL, per-IP limits, proof per criterion

**Keys.** The demo accounts above are public. The provider key (`/v1/*` routes) is sent privately and is not in the repository.

```
# provider traffic with money checks (Node 24, no install, no Docker)
PROVIDER_KEY=<key> node scripts/review-traffic.ts --url https://gannar.sealwise.org
# k6 browser-like flow over the public host, no key (needs Docker; docs/public-load-test.md)
node loadtest/run.ts public --url https://gannar.sealwise.org --rate 60 --duration 3m
# k6 provider scenario against the public URL, with the private key (needs Docker)
PROVIDER_KEY=<key> API_URL=https://gannar.sealwise.org BACKOFFICE_URL=https://gannar-backoffice.sealwise.org OPERATOR_USER=operator OPERATOR_PASSWORD=operator-demo node loadtest/run.ts reserve-1000rps --rate 20 --duration 1m
```

The last command has **not been run against the public URL**. The player host does not serve the operator API, so the runner logs in and reads the reconciliation through the back office host (`BACKOFFICE_URL`). The first command was run against the deployed `85fe4b8` and passed 13 of 13 ([run](docs/test-evidence/20261221T1110-T183-review-traffic-85fe4b8-pass.txt)).

**Per-IP limits, and why.** The demo is a shared site on one home host, with public passwords, so one visitor must not be able to take it away from the others or guess passwords. The web app allows 300 requests and 20 logins per minute per address on each of its 2 replicas (`429` with `Retry-After`); five wrong passwords for one account from one address block it for one minute; the browser simulator is capped at 200 requests per second, 120 seconds and 200 players, one run at a time. These limits are not the capacity of the service: that is measured with k6 on the local stack ([Measured performance](#measured-performance-15-points)).

**Where every acceptance criterion is proven:** [`docs/ca-traceability.md`](docs/ca-traceability.md).

## Quick start (local)

Requirements: Docker, Node 24 for the repository scripts. **The JS toolchain only runs in a container, through `scripts\pnpm.cmd`** (Windows; conventions/09). Never run `pnpm` on the host.

**Linux and macOS:** `scripts\pnpm.cmd` is a Windows batch file (it exists because Windows Smart App Control blocks the toolchain's native binaries on the author's host); it only wraps `pnpm` in a Linux container. Everywhere else run `pnpm` directly instead: Node 24 and `corepack enable` (the repository pins `pnpm@10.6.4`), then replace `scripts\pnpm.cmd` with `pnpm` in the commands below, for example `pnpm install --frozen-lockfile` and `pnpm -r test`. Two details differ: start the dev Postgres first and export `TEST_DATABASE_ADMIN_URL=postgres://gannar:gannar_dev@127.0.0.1:5440/postgres` (without it the tests look for `host.docker.internal`, which only resolves inside the Windows container), and the simulator's `--base-url` is then `http://127.0.0.1:8080`. The end-to-end tests need Playwright's Chromium (`pnpm exec playwright install chromium`). The `node scripts/*.ts` and `node loadtest/*.ts` commands run as written on any OS with Node 24 and Docker (k6 runs in its own container; `scripts/check-quality.ts` already uses plain `pnpm` outside Windows). The PowerShell-only helper `scripts/launch-agent.ts` belongs to the authoring workflow and is not needed to run or review the project.

```
scripts\pnpm.cmd install --frozen-lockfile
scripts\pnpm.cmd -r typecheck
scripts\pnpm.cmd -r lint
scripts\pnpm.cmd -r test            # needs the dev Postgres: docker compose -f infra/dev/docker-compose.yml up -d

# Multi-replica stack (T14): PostgreSQL 17, 3 API replicas, Caddy on 127.0.0.1:8080
docker compose -f infra/dev/docker-compose.stack.yml up -d --build --wait
docker compose -f infra/dev/docker-compose.stack.yml --profile web up -d --build   # optional: 2 web replicas
node scripts/smoke.ts               # brings the stack up if needed, then 24 checks (round trip, replays, reconciliation)
node scripts/smoke-public.ts --url https://gannar.sealwise.org --backoffice-url https://gannar-backoffice.sealwise.org   # 24 checks over the public hosts
node scripts/latency-public.ts --url https://gannar.sealwise.org --seconds 600 --rps 4    # one paced demo player; exit 1 if bet, settle or wallet p99 >= 300 ms (D148)
scripts\pnpm.cmd --filter simulator start -- --base-url <url> --provider-key <key> --seed 7 --rate 50 --duration 30 --chaos   # simulator (also on the back office Overview); <url> as seen from the container
node scripts/check-quality.ts       # react-doctor + nestjs-doctor (see Code quality gates)

# Load tests (k6 runs in a pinned container); bash syntax, PROVIDER_KEY is the stack's provider key
PROVIDER_KEY=gannar-stack-provider-key-dev-0001 OPERATOR_USER=operator OPERATOR_PASSWORD=operator-demo node loadtest/run.ts all
node loadtest/run.ts all --scale 0.05 --duration 30s     # quick run at 5% of the rate
node loadtest/chaos/crash-mid-batch.ts                   # 20,000 results with SIGKILL of replicas and of Postgres
node loadtest/run.ts chaos                               # kill-replica and restart-stack under load
node scripts/evidence.ts <task-id> <name> -- <command>   # run any command and save it in docs/test-evidence/
```

Each k6 run writes `docs/test-evidence/<stamp>-T16-<scenario>.md` with the thresholds and the reconciliation result. The stack smoke check is saved in [`20261218T1443-T40a-stack-smoke-pass.txt`](docs/test-evidence/20261218T1443-T40a-stack-smoke-pass.txt); the production compose smoke in [`20261218T1452-T19-prod-smoke-final-pass.txt`](docs/test-evidence/20261218T1452-T19-prod-smoke-final-pass.txt).

## Architecture

- **Diagram 1, system** (components, bet journey reserve -> debit -> settle with retries, out-of-order events, six failure scenarios, each linked to the criterion that proves it): [`docs/diagrams/01-system.md`](docs/diagrams/01-system.md).
- **Diagram 2, AWS production** (draw.io source [`02-aws-production.drawio`](docs/diagrams/02-aws-production.drawio), exports [PNG](docs/diagrams/02-aws-production.png) / [SVG](docs/diagrams/02-aws-production.svg), per-service justification and discarded alternatives): [`docs/diagrams/02-aws-production.md`](docs/diagrams/02-aws-production.md).
- **Monthly cost on AWS, both regions** (On-Demand, public price list read 2026-12-17, every unit price in the table): **$1,742.50/month in us-east-1 and $2,728.94/month in sa-east-1 (+57%)** - [`docs/aws-cost.md`](docs/aws-cost.md). The assumptions (1,000 req/s for 3 h a day, 50 req/s otherwise) are in that file; p99 on AWS is not measured. The design serves the two public hostnames as in the demo ([D918](docs/decisions.md)). **Recommendation for Colombian players: us-east-1.** It is the cheaper region by our own numbers ($1,742.50 against $2,728.94 a month) and from Bogota it is usually closer than sa-east-1, with CloudFront edge locations in Bogota in front. This is a recommendation, not a measurement: no latency from Colombia to either region was measured here.

Stack (D006): NestJS 11 on Fastify, TypeScript everywhere, PostgreSQL 17 with the money-critical steps in PL/pgSQL (D007); Next.js 16, Tailwind v4, shadcn/Radix, lucide-react, TanStack Query, Zustand; UI in `en`, `es`, `pt`. Demo deploy: BOSGAME host behind Cloudflare Tunnel, two hostnames (D004, D914); production design: AWS (diagram 2).

**Deployed demo, as verified.** One host runs the whole stack: a proxy in front of 3 API replicas, the web replicas, two Cloudflare Tunnel connectors and one PostgreSQL. Plain HTTP on both hostnames answers `308` to HTTPS through a Cloudflare redirect rule ([how and how to undo it](docs/deployed-verification.md), checked in [the verification run](docs/test-evidence/20261221T0108-T169-verify-deployed-e6ff429-pass.txt)). The deploy also applies the idempotent operations scripts, among them the one that publishes the live odds floor as an audited rule-set version ([D182](docs/decisions.md), [`deploy-ops`](docs/test-evidence/20261221T0008-T166-deploy-ops-pass.txt)); on the server it is rule set version 3 ([run](docs/test-evidence/20261221T0110-T169-live-floor-on-deployed-pass.txt)).

```
apps/api  apps/web  apps/simulator  packages/{contracts,ui,i18n}  loadtest/{k6,chaos}  infra/{dev,prod}
```

## Money consistency (25 points)

The rules are in [`conventions/03-money-and-consistency.md`](conventions/03-money-and-consistency.md). Each guarantee below says how it is enforced and how it is proven. **Every money test ends with the reconciliation check, and each guarantee was also shown failing against a naive implementation** (the red runs are saved), so a green run means something.

| Guarantee | How it holds | How it is proven |
|---|---|---|
| **No negative balance, no spending held funds** | `FOR UPDATE` on the wallet row, `CHECK` constraints on balance and held, one append-only ledger row per movement | Constraint tests (T03: [`0045-T03-schema-pass`](docs/test-evidence/20261218T0045-T03-schema-pass.txt), 74 tests). 200 concurrent reserves of one player: only the affordable ones are accepted; the naive version accepts 200 of 200 and breaks 192 debits ([`1011-T11-same-player-naive-red-FAIL`](docs/test-evidence/20261218T1011-T11-same-player-naive-red-FAIL.txt)) |
| **Hard limits never exceeded under concurrency, not by 1 cent** | Limits evaluated inside the wallet transaction; event liability by a conditional `UPDATE ... WHERE used + x <= cap`, event rows locked in ascending id (no deadlocks) | Concurrency suite ([`1013-T11-concurrency-pass`](docs/test-evidence/20261218T1013-T11-concurrency-pass.txt), [lane run](docs/test-evidence/20261218T1017-T11-concurrency-lane-pass.txt)). Naive reds: [event liability 131.57 over a 100.00 cap](docs/test-evidence/20261218T1011-T11-event-liability-naive-red-FAIL.txt), [multi-event locks](docs/test-evidence/20261218T1012-T11-multi-event-locks-naive-red-FAIL.txt) |
| **No duplicate charge, with retries, concurrent duplicates or after a restart** | The idempotency key is claimed first under a unique key `(operation, reserveId)` with the canonical payload hash; the answer is stored write-once; same key with another payload is `409` (D106) | T06 ([`0218-T06-idempotency-pass`](docs/test-evidence/20261218T0218-T06-idempotency-pass.txt)): 100 concurrent identical reserves, replays also after an API restart. Naive red without a unique key: [13 of 19 fail](docs/test-evidence/20261218T0214-T06-idempotency-naive-red-FAIL.txt). Retry storm, each request sent 3 times: [`1011-T11-retry-storm-naive-red`](docs/test-evidence/20261218T1012-T11-retry-storm-naive-red-FAIL.txt) vs the passing suite; at load, k6 `retry-storm` has `double_applied == 0` ([final k6 run](docs/test-evidence/20261218T1500-T16-k6-final-pass.txt)) |
| **Results out of order or late** | Settle before debit applies an implicit debit (D008); events for an unknown bet are parked in a durable inbox and drained when the reserve arrives; a late debit answers `200 ALREADY_APPLIED`; cancel before reserve leaves a tombstone | T05 reds on each case ([operations](docs/test-evidence/20261218T0125-T05-operations-red-FAIL.txt), [settle before debit](docs/test-evidence/20261218T0125-T05-settle-before-debit-red-FAIL.txt), [parked](docs/test-evidence/20261218T0125-T05-parked-red-FAIL.txt)) then [green](docs/test-evidence/20261218T0220-T06-full-pass.txt), plus the naive reds in `0129-T05-*-naive-red-FAIL` |
| **Nothing lost or duplicated in a crash** | The money commit and the stored answer are one transaction; the provider re-sends unanswered calls with the same keys | **20,000 settles plus 6,000 late debits in 58.3 s with all 3 API replicas SIGKILLed mid-batch and Postgres SIGKILLed separately: 0 lost, 0 duplicated, 0 of 4,000 wallets differ** ([`1115-T15-crash-mid-batch-pass`](docs/test-evidence/20261218T1115-T15-crash-mid-batch-pass.txt), [summary](docs/test-evidence/20261218T1115-T15-crash-mid-batch.md)). **The same run against a naive settle pays 613 bets twice and leaves 582 of 4,000 players off** ([`1113-T15-crash-mid-batch-red-FAIL`](docs/test-evidence/20261218T1113-T15-crash-mid-batch-red-FAIL.txt)); the API's own reconciliation still said OK there, which is why the verdict also compares against what the provider expects (two-sided, D116) |
| **Chaos under load (D119)** | A replica lost behind the load balancer is invisible to the client (Caddy retries POSTs because every call has an idempotency key and the body is buffered) | Each of the 3 replicas SIGKILLed 25 s apart under k6 plus a witness provider: **0 failed requests, 0 s error window per kill, money exact** ([`1346-T17-kill-replica-pass`](docs/test-evidence/20261218T1346-T17-kill-replica-pass.md), [chaos run](docs/test-evidence/20261218T1349-T17-chaos-pass.txt)). Red: a naive settle under the same chaos double-pays 106 bets ([`1238-T17-chaos-naive-red-FAIL`](docs/test-evidence/20261218T1238-T17-chaos-naive-red-FAIL.txt)). Postgres and whole-stack restarts are not invisible (about 14-19 s of 503/connection errors at the client); money stays exact ([`1348-T17-restart-stack-pass`](docs/test-evidence/20261218T1348-T17-restart-stack-pass.md)) |
| **Reconciliation** | One read-only snapshot query checks: wallet = opening + ledger, held = open holds, no negative, exposure and event liability within caps; served by `GET /v1/backoffice/reconciliation` and used as the end check of 16 money test files (D107) | [`0532-T07-reconciliation-pass`](docs/test-evidence/20261218T0532-T07-reconciliation-pass.txt); it is shown to detect each kind of corruption injected ([red run](docs/test-evidence/20261218T0225-T07-reconciliation-detects-corruption-red-FAIL.txt)); every k6 scenario ends with a clean reconciliation |
| **Database down is `503`, not corruption or `500`** | Connection errors map to `503 OVERLOADED` + `Retry-After` (D117) | [`1127-T15a-db-down-pass`](docs/test-evidence/20261218T1127-T15a-db-down-pass.txt) |

Idempotency and ordering rules in full: [spec 003](specs/003-wallet-api.md).

## Risk model (20 points)

Full model and acceptance criteria: [`specs/002-risk-model.md`](specs/002-risk-model.md) (decisions [D111](docs/decisions.md), [D121](docs/decisions.md), [D122](docs/decisions.md), [D109](docs/decisions.md)). Two layers, so that what must be exact is exact and what is judgement stays editable:

1. **Hard limits** (checked atomically inside the wallet transaction; each rejection stores the limit, the value and why). Base values of rule set v1, scaled by the player's level:

| Reason code | Rule (LOW level) | Why |
|---|---|---|
| `INSUFFICIENT_FUNDS` | stake > balance - held | never negative |
| `STAKE_BELOW_MIN` / `STAKE_ABOVE_MAX` | 0.10 / 500.00 (live 250.00) | dust and probing / caps single-bet loss; live prices move faster |
| `PAYOUT_ABOVE_MAX` | 50,000.00 per bet | caps single-bet liability |
| `PLAYER_EXPOSURE_LIMIT` | 100,000.00 open net liability per player | what one account can win at once |
| `EVENT_LIABILITY_LIMIT` | 2,000,000.00 per event (full net liability charged to every event of an accumulator: conservative on purpose) | correlated loss on one match |
| `VELOCITY_LIMIT` | 20 bets in 10 s | bots and bursts |
| `DAILY_LOSS_LIMIT` | net loss of the UTC day plus this stake above 25,000.00 | bounds what one player loses in a day, which no per-bet or open-bet cap does (D171) |
| `TOO_MANY_SELECTIONS`, `ODDS_OUT_OF_RANGE`, `DUPLICATE_SELECTION`, `CURRENCY_MISMATCH` | 10; 1.01-1000.00 (from 1.05 when a leg is live, a rule published after v1, D182); same event+market twice; wallet currency | bad or correlated input; a near-certain live side is not a market a book keeps open |
| `PAYOUT_MISMATCH` | declared payout differs from stake x product(odds) by more than 1 cent | the provider cannot under-declare liability |
| `PLAYER_BLOCKED` | level BLOCKED | operator or score block |
| `MARKET_SUSPENDED`, `ODDS_CHANGED` | on the demo matches: the market is not on offer (live play closed it) or the price is not the current one | the server owns the price; no bet on what already happened (D132, D146) |
| `EVENT_CLOSED` | the player already settled this match, so knows its outcome | nothing is bet on a known result (D134, D137) |
| `SAME_EVENT_LEGS` | two markets of one match in one bet | correlated legs must not be multiplied as independent (D134) |

2. **Behavioural score and level.** Seven signals computed from rolling counters (EWMA and fixed windows, never a scan):

| Signal | Condition (v1) | Points |
|---|---|---|
| `STAKE_SPIKE` | stake >= 5x / >= 10x the player's EWMA (>= 5 bets of history) | 20 / 35 |
| `SHARP_PROFIT` | profit ratio over the last 50 settled >= 0.5 / >= 1.0 (>= 20 settled) | 25 / 40 |
| `LIVE_HEAVY` | live share of the last 50 bets >= 0.8 | 10 |
| `BURST_CADENCE` | >= 10 / >= 20 bets in 10 s | 15 / 30 |
| `LIMIT_PROBING` | >= 3 limit rejections in 5 min | 20 |
| `LONGSHOT_ACCA` | share of bets with combined odds >= 50 is >= 0.5 | 10 |
| `HIGH_REJECT_RATIO` | rejected / requests >= 0.5 in the last 20 | 10 |

Score = min(100, sum). **LOW 0-24 (x1.0), MEDIUM 25-49 (x0.5), HIGH 50-74 (x0.2), BLOCKED >= 75 or operator override (rejects all).** The multiplier scales the money caps and velocity. **Escalation is immediate; de-escalation only after a 15-minute cool-down below the threshold**, so a probing player cannot flap between levels. Each signal's thresholds and points are in the rule set, so they can be justified and tuned against the simulator profiles rather than hard-coded.

3. **Runtime rules with audit.** A rule set is an immutable versioned JSON document. The operator publishes a new version with a mandatory reason; invalid sets are rejected with field errors; a stale `baseVersion` is `409`, and of 12 concurrent publications exactly one wins. Every replica picks it up through `LISTEN/NOTIFY` plus a 5 s poll, with no restart. The append-only `rule_audit` keeps who, when, old, new, diff and reason. Every decision stores the rule-set version, the score, the signals and the limit checks, and the back office renders the explanation per bet. An operator can set or clear a player's level with a reason, also audited.

Proof: signals each flag their simulator profile and a casual player stays LOW ([`0932-T10-risk-pass`](docs/test-evidence/20261218T0932-T10-risk-pass.txt), 34 red assertion failures first); rules publishing, audit, stale and concurrency ([`0801-T09-rules-pass`](docs/test-evidence/20261218T0801-T09-rules-pass.txt), naive concurrent-publish red [3 of 12 win](docs/test-evidence/20261218T0557-T09-rules-concurrency-naive-red-FAIL.txt)); level scaling inside SQL shown against a naive variant that does not scale ([`1402-T40a-level-scaling-naive-red-FAIL`](docs/test-evidence/20261218T1402-T40a-level-scaling-naive-red-FAIL.txt)).

**Why these numbers** ([`docs/risk-justification.md`](docs/risk-justification.md), simulated data only): under the LOW limits one bet costs the house at most 49,999.90, one player's open bets 100,000 and one event 2,000,000; one player loses at most 25,000.00 net in a UTC day (D171). No single signal can reach HIGH or BLOCKED. Over 200 seeds and 15 simulated minutes, 19% of casual players reach MEDIUM through one lucky long shot (more in longer sessions), with 0% of their bets refused for it, so the default is kept (D165); high rollers are the costly false positive (87% at MEDIUM or more, 23% of their bets refused because of the level).

## Measured performance (15 points)

**The short answer.** At 1,000 req/s for 5 minutes the latest runs pass every threshold: 3 of 3 with k6 on a second machine, and 3 of 3 with k6 on the same quiet PC. Earlier runs of that rate failed some of the time (below). At 1,200 req/s it is not a sure pass (1 of 2 with k6 on the same PC, 0 of 3 from the second machine). It does not pass everything: `hot-event` fails its dropped-iterations limit, 1,500 req/s fails, and the demo host is far slower (**about 200 to 300 req/s**, on an older commit). Money reconciled after every run that reached reconciliation.

**1,000 and 1,200 req/s on 2026-12-21,** 5 minutes each, fresh stack before every run, K = 8:

| Runs | Result |
|---|---|
| Three official runs at 1,000 req/s, before the warm-up change (D184) | 2 of 3 pass; the failing run crossed reserve p99, dropped iterations and server errors, money clean ([1](docs/test-evidence/20261221T0227-T172-official-1000-5m-1-FAIL.txt), [2](docs/test-evidence/20261221T0233-T172-official-1000-5m-2-pass.txt), [3](docs/test-evidence/20261221T0238-T172-official-1000-5m-3-pass.txt)) |
| Interleaved pairs at 1,000 req/s: previous code against warm-up and idle connections kept open (D185, D186) | previous 1 of 3 ([1](docs/test-evidence/20261221T0255-T173-ab1000-main-1-FAIL.txt), [3](docs/test-evidence/20261221T0306-T173-ab1000-main-3-FAIL.txt), [5](docs/test-evidence/20261221T0317-T173-ab1000-main-5-pass.txt)), changed 3 of 3 ([2](docs/test-evidence/20261221T0301-T173-ab1000-cand-2-pass.txt), [4](docs/test-evidence/20261221T0312-T173-ab1000-cand-4-pass.txt), [6](docs/test-evidence/20261221T0323-T173-ab1000-cand-6-pass.txt)). A small sample: better and steadier, not "always" |
| k6 on a second machine (the demo host as generator only), over an SSH tunnel on the home network (D188) | 1,000 req/s 3 of 3 pass; 1,200 req/s 0 of 3; money reconciled after all six (`docs/test-evidence/*T176-remote-*`). Why 1,200 fails there was not diagnosed |

**Full suite, developer PC** (16 cores, quiet, 3 replicas, K = 8, k6 on the same machine, 2026-12-20, the code before the changes above; not run again since). The suite at 1,000 req/s is saved as [failed](docs/test-evidence/20261220T1939-T150-suite-1000-FAIL.txt) because of `hot-event`; the other four scenarios pass every threshold.

| Scenario (full rate) | Reserve p99 | Result |
|---|---|---|
| `reserve-1000rps`, 1,000 req/s, 5 min | 90.8 ms (debit 27.6 ms), 995.7 req/s | pass ([run](docs/test-evidence/20261220T1930-T16-reserve-1000rps.md)) |
| `reserve-1000rps` at 1,200 req/s, 5 min, first run | 307.1 ms (debit 128.2 ms), 1,192.4 req/s, no server error | **fail**: reserve p99, 612 iterations dropped, limit 360 ([run](docs/test-evidence/20261220T1919-T16-reserve-1000rps.md)) |
| `reserve-1000rps` at 1,200 req/s, 5 min, second run | 89.9 ms (debit 35.5 ms), 1,194.8 req/s | pass ([run](docs/test-evidence/20261220T1925-T16-reserve-1000rps.md)) |
| `hot-event` | 244.4 ms, no failed requests | **fail**: 123 iterations dropped, limit 60 ([run](docs/test-evidence/20261220T1935-T16-hot-event.md)) |
| `same-player-burst` | 286.3 ms | pass ([run](docs/test-evidence/20261220T1936-T16-same-player-burst.md)) |
| `retry-storm` | 15.1 ms | pass ([run](docs/test-evidence/20261220T1936-T16-retry-storm.md)) |
| `settle-storm` | 112.6 ms (settle 19.7 ms) | pass ([run](docs/test-evidence/20261220T1937-T16-settle-storm.md)) |

- **1,200 req/s has little margin.** Besides the two runs above, an [earlier pass on an older commit](docs/test-evidence/20261220T1327-T143-official-1200-pass.txt) (p99 92.8 ms) is kept; it describes an older commit.
- **1,500 req/s fails.** It was not re-run on the 2026-12-20 suite code or later: the last runs, 2 minutes each, are from before the decision counter (D179) and fail reserve p99 and dropped iterations with no server error ([1](docs/test-evidence/20261220T1651-T147-ab-base-1-FAIL.txt), [2](docs/test-evidence/20261220T1657-T147-ab-base-3-FAIL.txt)). An earlier diagnosis saw PostgreSQL CPU bound, commits queueing on the WAL flush and k6 competing for the same machine ([run](docs/test-evidence/20261220T1306-T143-stalls-1500-FAIL.txt)).
  - Fewer round trips in the risk update passed reserve p99 and still dropped iterations ([1](docs/test-evidence/20261220T1654-T147-ab-t147-2-FAIL.txt), [2](docs/test-evidence/20261220T1700-T147-ab-t147-4-FAIL.txt)). It is not in main: at 1,200 req/s the code with it shed requests with 503 and the code before it did not (D180).
  - Waiting less on commits gave no measurable gain (D176), and no other replica, pool or memory setting was better (D177).
- **Chaos passed** on the same machine ([run](docs/test-evidence/20261220T1946-T150-chaos-pass.txt)): `kill-replica` 0 failed of 88,015 requests (reserve p99 73 ms), `replica-down` 0 failed of 88,022 (43 ms), `restart-stack` money intact with 27.6% of requests failed while PostgreSQL or the stack was down. The 20,000-result [crash run](docs/test-evidence/20261220T1949-T150-crash-pass.txt) passed on the same code.

**Before the final runs, same day, on `7bed6e2`** (kept). Both suites are saved as failed ([run 1](docs/test-evidence/20261220T0228-T127-clean-k6-all-1-FAIL.txt), [run 2](docs/test-evidence/20261220T0237-T127-clean-k6-all-2-FAIL.txt)). Reserve p99; thresholds are those of the table further down.

| Scenario (full rate) | Run 1 | Run 2 |
|---|---|---|
| `reserve-1000rps`, 5 min | **fail**: p99 319.2 ms, dropped iterations, 994.3 req/s | pass: p99 31 ms, 996 req/s |
| `hot-event` | pass: p99 171.4 ms | **fail**: p99 671.6 ms, dropped iterations |
| `same-player-burst` | pass: p99 215.1 ms | pass: p99 253.9 ms |
| `retry-storm` | pass: p99 14.2 ms | pass: p99 15.8 ms |
| `settle-storm` | pass: p99 237.9 ms | pass: p99 25.5 ms |

- **`hot-event` is not proven fixed.** The change of T127 (one wait per event counter, D168) was in that code; the scenario passed once and failed once, and it still fails on dropped iterations in the final run above.
- **1,100 req/s did not pass:** 1,092.6 req/s for 5 min, reserve p99 339.3 ms and dropped iterations over the limit, no 5xx, reconciliation clean ([run](docs/test-evidence/20261220T0249-T128-clean-rate-steps-pass.txt); the file says `pass` because the script exited 0, the k6 thresholds inside it failed).
- **Chaos passed** then too ([run](docs/test-evidence/20261220T0243-T127-clean-chaos-all-pass.txt)): `kill-replica` 0 failed of 88,017 requests (reserve p99 60 ms), `replica-down` 0 failed of 88,023 (36 ms), `restart-stack` money intact with 22.5% of requests failed while PostgreSQL was down.

**Demo host** (measured on an older commit than the final runs; Ryzen 3 5400U, 4 cores and 8 threads, a throwaway copy of the stack at `108a439`, k6 on the same 4 cores, so the generator competes with the service). Only `reserve-1000rps` was run:

| Offered | Achieved | Reserve / debit p99 | Result | Reconciliation |
|---|---|---|---|---|
| 200 req/s, 2 min | 198.9/s | 10.3 / 4.7 ms | pass (one run) | clean ([run](docs/test-evidence/20261220T0311-T128-bosgame-rate-idle-pass.txt)) |
| 300 req/s, 2 min | 297.5/s | 320.4 / 44.6 ms | **fail**: p99, dropped iterations | clean ([same file](docs/test-evidence/20261220T0311-T128-bosgame-rate-idle-pass.txt)) |
| 300 req/s, per-second timeline | 298/s | under 300 ms | **fail**: 70 iterations dropped (limit 45), in two stalls | not run ([run](docs/test-evidence/20261220T0314-T128-bosgame-timeline-300-FAIL.txt)) |
| 300 req/s, 2 min, host still loaded | 291.8/s | 3,728 / 769 ms | **fail** | clean ([run](docs/test-evidence/20261220T0305-T128-bosgame-rate-capacity-pass.txt)) |
| 1,000 req/s, 5 min | 960/s | over 300 ms | **fail**: failed requests, 5xx, p99, dropped | **not reached**: the runner stopped on a file permission error ([run](docs/test-evidence/20261220T0257-T128-bosgame-k6-all-FAIL.txt)) |
| 1,100 req/s, 5 min, host still loaded | 1,036.8/s | over 300 ms | **fail** | **not reached**, same error ([run](docs/test-evidence/20261220T0302-T128-bosgame-rate-steps-pass.txt)) |

**About the stalls.** They are seconds in which latency jumps and k6 drops iterations. No CPU samples are saved with these runs. The earlier measurement on the developer PC ([`disk-vs-tmpfs`](docs/test-evidence/20261219T2342-T125-disk-vs-tmpfs-pass.txt), D167) saw higher CPU pressure in the Docker VM during slow seconds; whether that is cause or effect was not established. A 1,000 req/s diagnosis run on the quiet PC, on an earlier commit, had [0 slow seconds of 176](docs/test-evidence/20261220T1303-T143-stalls-1000-pass.txt); that does not identify what caused them. No per-second samples were saved for the failed 1,200 req/s run above, so whether it was a stall is not known.

### Earlier runs, on `db353d0` (kept, including the failed ones)

**What was measured:** the whole k6 suite at full rate in one go on 2026-12-20 (UTC) on the service code of `db353d0` (T125), after a Docker Desktop restart and with desktop apps closed, on the local multi-replica stack (3 API replicas, Caddy, PostgreSQL 17) with K = 8 event shards as in production, k6 on the same 16-core machine. The suite is saved as **failed** ([`0046-T125-k6-all-clean-machine-FAIL`](docs/test-evidence/20261220T0046-T125-k6-all-clean-machine-FAIL.txt)): four scenarios pass, `hot-event` does not. It is one run, and earlier runs of the same code failed more (below). The public URL was measured separately and only for latency (next subsection); AWS is not measured (see limitations).

| Scenario (full rate) | Requests | p50 / p95 / p99 | Thresholds | Reconciliation |
|---|---|---|---|---|
| `reserve-1000rps`: mixed reserve + debit, 1,000 req/s for 5 min | 299,896 (995.6/s) | reserve 9.7 / 22.3 / 95.1 ms; debit 4.6 / 10.4 / 29.2 ms | p99 < 300 ms, 0 5xx: **pass** | clean, 2,005 wallets ([run](docs/test-evidence/20261220T0037-T16-reserve-1000rps.md)) |
| `same-player-burst`: one wallet, 400 concurrent reserves | 402 | reserve 106.3 / 193.2 / 226.4 ms | at most 10 accepted, 0 overdrafts, 0 5xx, p99 < 2 s: **pass** | clean ([run](docs/test-evidence/20261220T0043-T16-same-player-burst.md)) |
| `retry-storm`: every request duplicated and replayed, 50 groups/s for 1 min | 57,005 (945.7/s) | reserve 5.0 / 9.0 / 13.3 ms | `double_applied == 0`, replies consistent: **pass** | clean ([run](docs/test-evidence/20261220T0043-T16-retry-storm.md)) |
| `settle-storm`: 20,000 settles/min for 1 min (with implicit debit) | 56,190 (501.3/s) | settle 6.1 / 10.9 / 15.8 ms; reserve 8.3 / 15.1 / 35.8 ms | p99 < 300 ms, 0 5xx: **pass** | clean ([run](docs/test-evidence/20261220T0044-T16-settle-storm.md)) |
| `hot-event`, K = 8: every bet on one event, 1,000 req/s for 1 min, right after `reserve-1000rps` | 58,969 (963.0/s) | reserve 12.1 / 458 / **1,675 ms** | p99 < 300 ms, 0 5xx: **fail** (621 `503`, 1,051 iterations dropped) | clean, 4,005 wallets ([run](docs/test-evidence/20261220T0042-T16-hot-event.md)) |

**Limitation: the holds one load abandons can hurt the next one.** `reserve-1000rps` never debits 70% of its bets (about 210,000 holds in 5 minutes, on other events than the one of `hot-event`). They expire 120 s later, and they arrive faster (700/s) than the single expirer releases them (about 490/s under load), so it is still releasing them while `hot-event` runs and competes with its reserves on the same PostgreSQL. That run shed `503 Retry-After` and crossed p99; money reconciled. `hot-event` run alone after the same restart passed: 59,983 requests, reserve p99 131.5 ms, 38 dropped ([run](docs/test-evidence/20261220T0029-T16-hot-event.md), [log](docs/test-evidence/20261220T0030-T125-hot-event-after-docker-restart-pass.txt)), and so did `reserve-1000rps` alone ([log](docs/test-evidence/20261220T0029-T125-reserve-after-docker-restart-pass.txt)). The cause is the expiry contention measured earlier (D158); this run has no lock samples of its own. **What would address it:** in the code, an expirer that backs off while requests are queueing (holds would stay longer, so limits reject more: it fails closed). The AWS design gives the database its own db.r7g.xlarge writer and takes the load generator off the host, which adds headroom, but it is still one writer, so it does not remove the competition. Neither is built or measured.

**Failed runs on the same code, before the restart.** No threshold or rate was lowered in any run. The first full-rate suite failed `reserve-1000rps` (p99 467.8 ms, 338 `503`) and `hot-event` (94 dropped) ([`2255-T125-k6-all-full-rate-FAIL`](docs/test-evidence/20261219T2255-T125-k6-all-full-rate-FAIL.txt)). Three `hot-event` runs on fresh stacks dropped 1,980, 173 and 127 iterations, reserve p99 1,529 / 272 / 256 ms ([`hot-event-k8-3runs-FAIL`](docs/test-evidence/20261219T2346-T125-hot-event-k8-3runs-FAIL.txt)). Two more `reserve-1000rps` runs failed: p99 and dropped iterations ([`2359-reserve-idle-machine-FAIL`](docs/test-evidence/20261219T2359-T125-reserve-idle-machine-FAIL.txt)), then, with desktop apps closed, 425 dropped against a limit of 300 ([`0016-reserve-apps-closed-FAIL`](docs/test-evidence/20261220T0016-T125-reserve-apps-closed-FAIL.txt)). Money was clean after every run. So a good result here depends on the state of the test machine.

**The same scenarios have also done better before.** On `935299a`, on 2026-12-19, `reserve-1000rps` passed with reserve p99 97.6 ms and 0 errors ([run](docs/test-evidence/20261219T1134-T16-reserve-1000rps.md)). To tell a regression from the machine, both images were run alternately for 170 s: the old one failed 2 of 2 and the current one 1 of 2 ([`ab-reserve`](docs/test-evidence/20261219T2319-T125-ab-reserve-935299a-vs-db353d0-pass.txt)). The failures are short stalls of some seconds. They also happen with PostgreSQL data in RAM, so the disk is not needed to cause them, and the slow seconds come with 2 to 6 times the usual CPU pressure in the Docker VM ([`disk-vs-tmpfs`](docs/test-evidence/20261219T2342-T125-disk-vs-tmpfs-pass.txt), [scripts](docs/test-evidence/20261219T2350-T125-diagnostic-scripts.md)). What starts a stall was not identified (D167).

**Why iterations are dropped (T95, D158), measured with a per-second timeline ([`loadtest/timeline.ts`](loadtest/timeline.ts)).** Two causes, both in the service or the machine, not in k6, so k6 was not changed:

1. **Cold start.** In the first second reserve p50 is about 200 ms and p99 about 450 ms (steady state: about 11 ms), so the 200 pre-allocated virtual users run out. On a fresh stack, short runs dropped 68 to 157 iterations, all in that first second, in 4 of 4 ([`cold-start-all-seconds`](docs/test-evidence/20261219T1324-T95-cold-start-all-seconds-pass.txt); an earlier series: 76 to 108, [`cold-start-before`](docs/test-evidence/20261219T1309-T95-cold-start-before-pass.txt)). Full runs on a fresh stack are at the limit: 52 and 59 dropped (pass), 64 dropped (fail, p99 176 ms, [`hot-official-fresh`](docs/test-evidence/20261219T1313-T95-hot-official-fresh-FAIL.txt)). Opening the whole database pool at boot was tried and discarded: 36 to 114 dropped ([`cold-start-pool-warm`](docs/test-evidence/20261219T1312-T95-cold-start-pool-warm-pass.txt)).
2. **Abandoned holds expiring under load.** `hot-event` never debits its bets, so their holds expire 120 s later. If another run is in progress then, the expiry job and every new bet wait for the same event liability rows: 252 dropped and p99 713 ms, with money still clean ([`hot-official-expiring`](docs/test-evidence/20261219T1316-T95-hot-official-expiring-FAIL.txt), [lock samples](docs/test-evidence/20261219T1305-T18-measure-T95-hot-run3.md)); one such run also answered 5xx ([timeline](docs/test-evidence/20261219T1300-T95-hot-timeline-warm-FAIL.txt)). **Changed in T97 (D159):** one replica expires at a time, with a 20 ms pause between batches. In the repeatable version of this scenario ([`loadtest/expiring.ts`](loadtest/expiring.ts)) the run during which 60,000 holds expire went from reserve p99 748 ms and 339 dropped ([before](docs/test-evidence/20261219T1358-T97-expiring-before3-FAIL.txt)) to 212 ms and 46 dropped, then 163 ms and 41 ([after](docs/test-evidence/20261219T1407-T97-expiring-after-pass.txt), [again](docs/test-evidence/20261219T1415-T97-expiring-after2-pass.txt)). The price then was a later release, up to 120 s after the TTL. **T99 (D160):** a backlog is now drained run after run instead of waiting for the next 5 s tick; in the same scenario the latest release went from 125 s to 39 s after the TTL, with 188 ms p99 and 39 dropped ([before](docs/test-evidence/20261219T1434-T99-expiring-before-FAIL.txt), [after](docs/test-evidence/20261219T1441-T99-expiring-after-pass.txt); debit, settle and cancel refuse an expired hold from the TTL on).

**Tuning story (D118).** The first full-rate run **failed**: reserve p99 1,113 ms and about 17.9k `503 OVERLOADED` sheds ([`1135-T16-k6-FAIL`](docs/test-evidence/20261218T1135-T16-k6-FAIL.txt)), money still consistent. Instead of guessing, a sampler ([`loadtest/measure.ts`](loadtest/measure.ts): `pg_stat_activity` wait events, `pg_locks`, pool gauges, `pg_stat_statements`, WAL stats) found the cause: not the bets but the hold-expiry job. A batch of 500 expirations held up to 500 wallet locks and every event-liability row for 0.3-0.9 s, so every reserve queued behind it. Four other hypotheses were tested with data and **rejected** (event-row lock with K = 1, connection pool oversubscription, Postgres settings such as `commit_delay`, the load generator on the same host). The fix was to shorten the lock hold without weakening any lock: batches of 25 drained in a loop, same SQL and lock order.

| | reserve p50 / p95 / p99 | 5xx (503 shed) |
|---|---|---|
| Before ([T18 baseline](docs/test-evidence/20261218T1142-T18-measure-baseline.md)) | 9.0 / 458 / **837 ms** | 12,638 |
| After, batch 25 ([`1155-T18-expiry-batch-25-pass`](docs/test-evidence/20261218T1155-T18-expiry-batch-25-pass.txt)) | 9.3 / 26.9 / **66.7 ms** | 0 |

Discarded with data: more event shards, bigger pools, `synchronous_commit = off` or `fsync = off` (never: durability), a higher shed threshold (it was a symptom). Full table and reasoning: [D118](docs/decisions.md).

**Hot wallet trade-off.** Every money operation on a wallet holds that wallet's row lock until it commits: reserve about 1.6 ms, debit and settle about 0.8 ms, plus about 0.6 ms for the durable commit ([`1206-T18-measure-lock-hold-low-rate`](docs/test-evidence/20261218T1206-T18-measure-lock-hold-low-rate.md)). So one wallet processes roughly 400 reserves per second, and 400 concurrent bets on the same wallet wait for each other (p99 1,609.5 ms in the [run of `935299a`](docs/test-evidence/20261219T1140-T16-same-player-burst.md); 174.5 ms in an [earlier run](docs/test-evidence/20261218T1457-T16-same-player-burst.md). It was repeated afterwards: 16 runs on the same code gave p99 132-662 ms ([fresh stack](docs/test-evidence/20261219T1222-T92-burst-head-fresh-pass.txt), [around `hot-event`](docs/test-evidence/20261219T1228-T92-burst-head-after-hot-pass.txt), [in the suite's order](docs/test-evidence/20261219T1235-T92-burst-head-t60-order-pass.txt)) and 7 runs on the [earlier run's commit](docs/test-evidence/20261219T1236-T92-burst-f63a14c-fresh-pass.txt) gave 149-403 ms, so no regression was found; the 1.6 s run was not reproduced and its cause is not identified). This is deliberate: the lock is what makes a double spend impossible, and the decision row commits together with the money. Moving the decision write out of the lock would be faster and would break "decision and money commit together", so it was rejected. Traffic spread over many players is not affected.

**Failover capacity (D119, D147).** The chaos suite kills replicas at 1,000 req/s offered and asks for 0 failed requests and reserve p99 under 300 ms. **The latest two runs met it** (the quiet-machine run above, and before it T125, service code of `db353d0`, after the Docker restart, [`chaos-after-docker-restart-pass`](docs/test-evidence/20261220T0037-T125-chaos-after-docker-restart-pass.txt)): `kill-replica` 0 failed of 88,019 requests, reserve p99 50 ms ([report](docs/test-evidence/20261220T0033-T17-kill-replica-pass.md)); `replica-down` 0 failed of 88,022, p99 34 ms ([report](docs/test-evidence/20261220T0034-T17-replica-down-pass.md)); `restart-stack` kept the money intact and 21.5% of its requests failed while PostgreSQL was down ([report](docs/test-evidence/20261220T0036-T17-restart-stack-pass.md)). **Two good runs do not close T58, which stays open: the run before them missed the target.** Money was exact in every run. In that run ([`chaos-all-FAIL`](docs/test-evidence/20261219T2326-T125-chaos-all-FAIL.txt)) `kill-replica` passed (100% of 87,956 requests, reserve p99 184 ms); `replica-down` failed (96.8% successful, p99 1,614 ms; the first errors came 52 s after the kill, in bursts, [report](docs/test-evidence/20261219T2324-T17-replica-down-FAIL.md)); `restart-stack` kept the money intact and 22.7% of its requests failed while PostgreSQL was down. The crash test passed again ([`crash-mid-batch-pass`](docs/test-evidence/20261219T2328-T125-crash-mid-batch-pass.txt): 20,000 settles and 6,000 late debits, nothing lost or duplicated). Two earlier runs on `935299a` met the target in a row ([first](docs/test-evidence/20261219T1150-T60-chaos-all-pass.txt), [second](docs/test-evidence/20261219T1158-T60-chaos-all-2-pass.txt)): `kill-replica` and `replica-down` with 100% of requests successful and reserve p99 between 43 and 76 ms. `restart-stack` kept the money intact but crossed the k6 thresholds while PostgreSQL was down (about 21-22% of requests failed). Earlier runs, with the load-shed threshold at 300: 3 of 5 runs with one replica down for the rest of the run and 2 of 6 fresh-stack runs killing each replica in turn met both limits; the worst run lost 8.9% of requests as `503 OVERLOADED` with `Retry-After`. The p99 limit is also crossed without any kill (341 and 453 ms in two of three control runs), so part of the tail comes from the host and its Docker disk (`WALWrite` waits), not from failover. Details and every run: [D147](docs/decisions.md). Before the D119 fix, 20-27% of requests were lost because the load balancer retried POSTs with an empty body ([`1242-T17-kill-replica-FAIL`](docs/test-evidence/20261218T1242-T17-kill-replica-FAIL.md)), found in the Caddy log and fixed with `request_buffers` (D119).

**Public latency through Cloudflare (T41).** [`1653-T41-public-latency-final-pass`](docs/test-evidence/20261218T1653-T41-public-latency-final-pass.txt): `node scripts/latency-public.ts --url https://gannar.sealwise.org --seconds 120 --rps 3`. This is **one demo player, paced at about 3 req/s so that it stays under the per-IP limit of the BFF; it is not a load test** (the load numbers are the k6 runs above). It plays the full flow through the public host, 76 rounds, every call `200` and every bet `ACCEPTED`:

| Route | n | p50 / p95 / p99 (ms) | max (ms) |
|---|---:|---|---:|
| session | 1 | 170 / 170 / 170 | 170 |
| match | 76 | 39 / 70 / 309 | 309 |
| bet (reserve + debit) | 76 | 53 / 314 / 355 | 355 |
| settle | 76 | 50 / 122 / 846 | 846 |
| wallet | 76 | 40 / 97 / 302 | 302 |

With 76 samples per route the p99 is the slowest request, not a stable percentile; read it as "no request took more than 0.85 s". **That run therefore did not show the public path meeting p99 < 300 ms** (bet 355, settle 846). The script now takes about 500 samples per route and separates Cloudflare and the tunnel from our stack (D148); its first production run ([`0518-T59-latency-public-before-FAIL`](docs/test-evidence/20261219T0518-T59-latency-public-before-FAIL.txt)) is not valid: its bet probe answered `400` every time, so no bet was timed. The probe was fixed to place real bets and report connection time apart from origin time (T75, T83) and run again, 600 s each:

| Run from | Result |
|---|---|
| The owner's PC ([run](docs/test-evidence/20261219T0601-T59-latency-public-after-probe-fix-FAIL.txt)) | **fail**: bet p99 305 ms (n=449); settle not measured (every bet was refused, `EVENT_CLOSED`) |
| The demo server itself, out through Cloudflare and back ([run](docs/test-evidence/20261219T0627-T59-latency-public-from-bosgame-pass.txt)) | pass: bet p99 77 ms (n=125), wallet 63 ms (n=932), settle 39 ms (only n=5) |

So the edge, tunnel and origin answer under 300 ms, and a visitor's own network adds to that: from the owner's PC the bet p99 was just above the target. The thin settle sample is backed by the public load run (settle p99 78 ms, [report](docs/test-evidence/20261219T0534-T61-public-load.md)).

**Earlier full-rate run.** The first suite that passed complete, before the match catalogue, the risk outbox, the database roles and the live schedule changed the money path, is [`20261218T1500-T16-k6-final-pass`](docs/test-evidence/20261218T1500-T16-k6-final-pass.txt) (reserve p99 64.4 ms at 995.8 req/s; it did not include `hot-event`).

**Public smoke, 24 of 24 checks** ([`1651-T41-public-smoke-two-hosts-pass`](docs/test-evidence/20261218T1651-T41-public-smoke-two-hosts-pass.txt)) against both public hostnames: health and readiness, `/metrics` not public, a demo session, a bet accepted and settled, the stake leaving and returning to the balance, a settle replay that does not move money twice, and the host split (each host answers `404` for the other host's routes).

## Player front and back office (10 points)

Built in GANNAR's visual identity ([`docs/design-tokens.md`](docs/design-tokens.md), `design/gannar/`); i18n `en`, `es`, `pt`; accessibility checked with axe in the end-to-end tests.

- **Sportsbook UI like gannar.com** (D917): match list with Live / Today / Tomorrow / Upcoming sections, event page with collapsible market groups, bet slip as a right panel (desktop) or bottom sheet (mobile), and a My bets tab with the settle action. Markets are generic (key, label, selections), so a richer catalogue drops in without rewriting the screens. The demo front places singles and accumulators of up to 3 selections, one per match; the server prices and checks every leg, and one refused leg refuses the whole bet (D949). The 3 is a product rule of the front: the provider API takes more selections (10 by the default rules). Nothing is shown as working that has nothing behind it: there is no search or casino, the Cashier button runs the demo top-up, and the other currencies of the balance menu are listed as not available in the demo (D943).
- **Live matches** (D146, D161, D927): a fixture schedule with ten matches in play at any moment (a kickoff every 3 minutes, about four goals a match), a 30-minute accelerated clock, prices that move, a goal and card feed, markets suspended after a goal or red card, and "odds changed, accept" in the slip. A pick that is gone or whose price moved is never placed (D929), and a retried bet is the same bet (D930).
- **Account menu and flags** (D128, D924, D925): balance menu (USD wallet with total, held and available, D943), demo name, latest 5 bets, link to the bet history, demo top-up, log out, language menu with inline SVG flags.
- **Live operations view** (D928): requests per second, p50/p95/p99 per stage, rejections by reason and the slowest decisions of the last 5 minutes.
- **Responsible gaming page** (D128): `/responsible-gaming` on the player host.
- **Back office**: rules editor with audit, player levels and overrides, decisions with their explanation, reconciliation, and the activity simulator ([spec 004](specs/004-apps.md)).
- **Simulator**: seeded profiles (`casual`, `high_roller`, `sharp`, `bot`, `prober`, `chaser`) that drive the real API; a seed gives the same request sequence ([spec 004](specs/004-apps.md)).

## Code quality gates

Owner rule ([`conventions/14`](conventions/14-code-quality-doctors.md), D915, D129): `apps/web` has to pass react-doctor with **zero findings**, and `apps/api` nestjs-doctor with **a score of at least 98 and zero errors**. Last saved run ([`1106-T182-quality-doctors-pass`](docs/test-evidence/20261221T1106-T182-quality-doctors-pass.txt)): **react-doctor: no issues found**, **nestjs-doctor: 100/100**, gate passed. Baselines before the work, kept as failing runs: web 53/100 with 1 error and 16 warnings ([`1613-T41c`](docs/test-evidence/20261218T1613-T41c-react-doctor-baseline-FAIL.txt)), API 89/100 with 5 errors ([`1621-T41d`](docs/test-evidence/20261218T1621-T41d-nestjs-doctor-baseline-FAIL.txt)).

- Both run **offline** (`--no-telemetry`) through `node scripts/check-quality.ts`, in a container, on **every push** (`.githooks/pre-push`) **and in CI** (`.github/workflows/code-quality.yml`), so `--no-verify` does not get code past the bar. The hook is enabled per clone (`git config core.hooksPath .githooks`), and the CI workflow has not run yet: the repository has no remote until it is published.
- **The gate asks react-doctor for no score, on purpose:** it computes its 0-100 score only through a remote API, so the gate runs with `--no-score` and sends nothing out. One run with the score was made with the owner's OK: 100/100 ([run](docs/test-evidence/20261221T1108-T182-react-doctor-score-pass.txt)). Zero findings is a stricter bar than a score threshold. nestjs-doctor computes its score locally, so it does report 100/100.
- Findings were fixed at the root, with two narrow, commented suppressions for react-doctor (D915); the API's fixes are a service layer and an explicit `@Public()` (D129).

## Security

Found in the T40 phase reviews (including a security review); the findings that mattered were **fixed and each fix was written as a failing test first**:

- **Any visitor could move any player's money through the web BFF** (the provider key was attached to every browser call). Fixed (D913, [`1351-T40b-bff-pass`](docs/test-evidence/20261218T1351-T40b-bff-pass.txt), red [`1328`](docs/test-evidence/20261218T1328-T40b-bff-red-FAIL.txt)): a signed per-browser player session, a narrow deny-by-default route list, payout and result decided on the server and handed back as a signed ticket, per-IP limits, and a cross-site check (`Sec-Fetch-Site`/`Origin`) on every non-GET route.
- **API ran as the database owner.** Now a limited role: no DDL, no `TRUNCATE`, no `DISABLE TRIGGER`, no UPDATE/DELETE on the append-only tables (D124, [`1436-T40a-app-role-pass`](docs/test-evidence/20261218T1436-T40a-app-role-pass.txt)).
- **Login rate limit was per replica**, so 3 replicas gave 3x the attempts. Now shared through Postgres (D125).
- **Public operator could break the demo for everyone.** The permission cannot be removed (public credentials are the reviewer flow), so a job restores baseline rules and clears overrides every hour, audited (D126).
- **Demo outcomes were computable from the match id.** Now drawn under an HMAC secret (D127).
- **Money and risk fixes:** a long-odds payout above the money maximum was a `500`, now a rejected bet with a decision (D123); a key whose parked event was dead-lettered answered `202 PARKED` forever, now `409` (D120); the risk update is retried and the level-lag claim in the spec was corrected from "one event" to "bounded by the velocity cap" (D121); lowering the event-liability cap with K > 1 shards is refused (D122).
- **The back office and the player path use separate database roles**, the back office one without money writes (D144).
- **The login limit could be passed with parallel requests** (20 of 20 wrong passwords verified against a limit of 5). Each guess is now counted before it is verified (D149).
- The last review ([`docs/security-review.md`](docs/security-review.md)) found no High issue. Its Low findings were fixed afterwards (D931-D933, D156, D157) except: per-replica BFF limits and the public operator's simulator access (accepted), and database backups that are private but not encrypted on the same host.
- Baseline: operator sessions `HttpOnly; Secure; SameSite=Strict`, argon2id with a decoy hash, roles deny by default, constant-time provider key, CSP with nonces, body limits and load shedding. Threat table: [`docs/threat-model.md`](docs/threat-model.md).

## Key decisions and discarded alternatives

All in [`docs/decisions.md`](docs/decisions.md), each with context, reason and what was discarded. The ones that carry the design:

| Decision | Chosen | Discarded |
|---|---|---|
| [D007](docs/decisions.md) money-critical steps in PL/pgSQL | One round trip, one transaction, locks held for about 1-2 ms | All-in-TypeScript with several round trips under a lock; Redis locks or in-memory queues (a second source of truth, lost on a crash) |
| [D008](docs/decisions.md) settle before debit | Implicit debit; unknown-bet events parked in a durable inbox | Refusing early settles; parking them until the debit (bets could hang forever) |
| [D016](docs/decisions.md) / [D142](docs/decisions.md) event liability | K = 8 sharded counters, applied by an owner script: with every bet on one event at 300 req/s, reserve p99 went from 1,959 ms (K = 1) to 53 ms | K = 1 (one hot row); locking every shard near the cap (deadlock risk). Cost: conservative near the cap, and the rule editor cannot lower the event cap at runtime |
| [D106](docs/decisions.md) idempotency | Claim first under a unique key + canonical payload hash, write-once stored answer | Check-then-insert (13 of 19 tests fail); storing 409/422 as replayable answers |
| [D111](docs/decisions.md) risk score | Counters and EWMA, level scales limits, immediate escalation, 15-minute cool-down | Scanning history per bet; a timer job for de-escalation |
| [D109](docs/decisions.md) runtime rules | Immutable versions, guarded publish, `LISTEN/NOTIFY` + poll | Mutable rule rows; an advisory lock for publishing; NOTIFY from application code |
| [D116](docs/decisions.md) crash proof | Two-sided verdict (provider expectation and wallet) | Trusting the API's own reconciliation (it said OK while 613 bets were double-paid) |
| [D118](docs/decisions.md) tuning | Shorten the expiry lock hold | Pool or Postgres tuning, relaxed durability, moving the decision row out of the lock |
| [D119](docs/decisions.md) failover | Caddy buffers bodies so POST retries work | Raising failure thresholds (hides a dead replica longer) |
| [D924](docs/decisions.md) player login | HS256 JWT in an HttpOnly `__Host-` cookie, revoked tokens kept until they expire | Anonymous session per browser (D913), open sign-up, trusting the browser for payout or results |
| [D145](docs/decisions.md) risk events | An outbox row in the money transaction, applied right after or by a sweeper: a crash no longer loses one | Porting the seven signals to SQL under the wallet lock |
| [D146](docs/decisions.md) demo catalogue | A fixture schedule with an accelerated 30-minute clock, derived from the match id | A live odds feed (out of scope); a fixed list of matches |
| [D930](docs/decisions.md) retried bet on the web | One key per bet attempt; the server derives the `reserveId` from it | A client-chosen `reserveId` |
| [D901](docs/decisions.md) AWS design | ECS Fargate, RDS Multi-AZ, no NAT | CloudFront on the provider API, NAT gateway, ElastiCache, SQS |

## Testing and evidence

- **Test-driven (conventions/13):** for every acceptance criterion the failing run is saved first (`*-red-FAIL.txt`), then the passing one. Where the risk is a race or a crash, a **naive implementation is also run** to show the test can fail (naive reds are kept). Failed runs are not deleted.
- **Latest full run: 1,724 tests passing,** with typecheck and lint ([run](docs/test-evidence/20261221T1105-T182-main-merge-check-pass.txt)): api 889, web 593, repo 63, i18n 48, contracts 44, k6 helpers 38, ui 31, simulator 18.
- **End to end:** Playwright with axe accessibility checks against the real API and the production web build, 147 passed and 15 skipped on the local stack ([`1102-T182-e2e-pass`](docs/test-evidence/20261221T1102-T182-e2e-pass.txt)).
- **Public smoke:** all checks passed over both public hostnames ([`0140-T54-k8-prod-public-smoke-pass`](docs/test-evidence/20261219T0140-T54-k8-prod-public-smoke-pass.txt)).
- **On the deployed server** (table under [Results at a glance](#results-at-a-glance)): `scripts/review-traffic.ts`, `scripts/verify-deployed.ts`, `scripts/failover-deployed.ts` and a read-only Playwright walk. The first failover accounting was wrong in the test script, not in the server; it is kept as a failed run with the SQL that shows it ([run 3](docs/test-evidence/20261221T0045-T159-failover-deployed-run3-script-accounting-FAIL.txt)).
- **Evidence folder:** [`docs/test-evidence/`](docs/test-evidence/) has more than 2,500 saved files; about 30% are named as red or failed runs, kept on purpose.
- Contract: `contracts/openapi.yaml` is linted ([`0003-T00-openapi-lint-pass`](docs/test-evidence/20261218T0003-T00-openapi-lint-pass.txt)) and the zod schemas in `packages/contracts` are tested against its examples, so the API and the contract cannot drift.

## Assumptions

- The provider is trusted to send `potentialPayout` and `selections`, and is authenticated by a key; the API still checks the payout against stake x product(odds) (`PAYOUT_MISMATCH`) and all limits.
- Money is simulated, in the wallet's own currency; there is no KYC, payment rail or real odds feed (out of scope in the brief).
- Load: 1,000 req/s for 3 h a day, 30 days a month, and 50 req/s otherwise, is the basis of the AWS cost in [`docs/aws-cost.md`](docs/aws-cost.md).
- On the demo front a bet names one match; through the provider API a bet may have several. Any event can arrive before the debit (D008) or more than once (idempotency, D106).
- Demo credentials are public on purpose; the hourly reset keeps the public operator from breaking the demo (D126).

## Known limits and honest numbers

- **The event cap cannot be lowered at runtime.** Event liability is split into K=8 shards, so the rule editor cannot lower the per-event cap while the stack runs (D142, D151).
- **The T58 target was not met in every run.** The target was 0% errors and reserve p99 under 300 ms with replicas killed under load. The latest runs met it ([2026-12-20](docs/test-evidence/20261220T1946-T150-chaos-pass.txt), [quiet machine](docs/test-evidence/20261220T0243-T127-clean-chaos-all-pass.txt), [after a Docker restart](docs/test-evidence/20261220T0037-T125-chaos-after-docker-restart-pass.txt)); the one before them missed it in `replica-down` ([T125](docs/test-evidence/20261219T2326-T125-chaos-all-FAIL.txt)), so T58 stays open; two earlier ones met it ([first](docs/test-evidence/20261219T1150-T60-chaos-all-pass.txt), [second](docs/test-evidence/20261219T1158-T60-chaos-all-2-pass.txt)); earlier ones missed it, 3 of 5 and 2 of 6 passing (see [D147](docs/decisions.md) and the failing runs, for example [`T58-kill-replica-1-shed300-FAIL`](docs/test-evidence/20261219T0124-T58-kill-replica-1-shed300-FAIL.txt)). Money was exact in every run.
- **The public load tests do not prove 1,000 req/s.** The browser-like k6 run goes at 5 req/s because of the per-IP limit on the BFF ([docs/public-load-test.md](docs/public-load-test.md)). The provider API, through Cloudflare and the tunnel, took about 100 req/s for 180 s ([run](docs/test-evidence/20261219T1336-T61-provider-load-public-100rps-pass.txt), made with `scripts/review-traffic.ts`, not k6): 19,500 requests, p99 140 ms over all of them, no 5xx, reconciliation clean. The source machine shares the home network's public IP with the server, so it is not a run from outside that network, and the point where the tunnel or uplink saturates was not found. The 1,000 req/s proof is made of local stack runs: reserve p99 90.8 ms on 2026-12-20 ([`reserve-1000rps`](docs/test-evidence/20261220T1930-T16-reserve-1000rps.md)) and 3 of 3 with k6 on a second machine on 2026-12-21 (D188); an earlier run of the same day failed at 319.2 ms ([run](docs/test-evidence/20261220T0218-T16-reserve-1000rps.md)).
- **The full-rate suite has never passed in one go.** In the latest full suite (2026-12-20) only `hot-event` fails, on dropped iterations ([suite](docs/test-evidence/20261220T1939-T150-suite-1000-FAIL.txt)). Results have varied with the state of the test machine: earlier the same day, run 1 failed `reserve-1000rps` and run 2 failed `hot-event` ([1](docs/test-evidence/20261220T0228-T127-clean-k6-all-1-FAIL.txt), [2](docs/test-evidence/20261220T0237-T127-clean-k6-all-2-FAIL.txt); earlier suites: [0046](docs/test-evidence/20261220T0046-T125-k6-all-clean-machine-FAIL.txt), [2255](docs/test-evidence/20261219T2255-T125-k6-all-full-rate-FAIL.txt)). The clean full-rate measurement (T60) is not met and stays open. Causes measured earlier (they do not explain every stall): short stalls of the test machine (they hit the older code too), the cold first second and, until T97, lock contention with the expiry job when abandoned holds on the same event expired during the load (see "Why iterations are dropped" above, D158, D159).
- **Abandoned holds are released at a limited rate.** One replica expires at a time: about 490 holds per second under 1,000 req/s and 820 idle, measured with every hold on one event ([under load and idle](docs/test-evidence/20261219T1441-T99-drain-rate-windows-pass.txt)). If never-debited holds keep arriving faster than that, the backlog grows without limit; their funds and event liability stay held, so the limits reject more bets (it fails closed).
- **Results so far.** T61 from the owner's PC passed ([report](docs/test-evidence/20261219T0534-T61-public-load.md): bet p99 114 ms, settle p99 78 ms, 0 unexpected errors), and the production reconciliation after it is clean ([`T61-prod-reconciliation-pass`](docs/test-evidence/20261219T0538-T61-prod-reconciliation-pass.txt)). The crash test ([`crash-pass`](docs/test-evidence/20261220T1949-T150-crash-pass.txt)) passes. Each k6 scenario at full rate passed in some run; no whole suite passed (see "Measured performance").
- **Native date inputs show mm/dd/yyyy,** whatever the UI language, because the browser decides the format.
## Known limitations

- **The 1,000 and 1,200 req/s numbers are local, and 1,200 did not pass every time.** They come from the stack on one 16-core machine (k6 on it, or on a second machine of the same home network, D188). The demo host (4 cores, k6 on the same machine) sustains only about 200 req/s: that run failed narrowly (32 dropped, limit 24), 400 req/s failed, and 1,000 did not hold (D191). Over the public URL the highest saved rate is about 100 req/s for 180 s ([run](docs/test-evidence/20261219T1336-T61-provider-load-public-100rps-pass.txt), source on the server's public IP), and the demo host and tunnel are not the production design. The AWS design is a design plus a cost model, **not deployed and not load tested**.
- **What the deployed failover run does not give** ([run](docs/test-evidence/20261221T0037-T159-failover-deployed-run4-pass.txt)):
  - `docker kill` counts as a manual stop for `restart: unless-stopped`, so killed containers stayed down until the script started them. That Docker restarts a process that crashes by itself is not proven by this run. To close it: kill the process inside the container and watch it come back.
  - With every API replica down there is no service, and the single host is one failure domain (one PostgreSQL, one proxy, one machine). The way out is the AWS design (diagram 2), which is not deployed.
  - An outage longer than the 120 s hold TTL makes holds expire before their debit arrives: the money is released, never charged (run 3: 144 holds, [SQL proof](docs/test-evidence/20261221T0045-T159-failover-deployed-run3-script-accounting-FAIL.txt)).
- **The production back office shows 217 dead letters on its overview.** They come from failover run 3: its script still sent results for bets the server could no longer apply them to, and the server refused and kept each one (`REFUSED_RESULT`); no money moved. The table is append-only, so they stay ([explanation](docs/deployed-verification.md)).
- **The bet flow was not repeated from the front on the public site** (no account allowed for it); the same API path was checked there ([run](docs/test-evidence/20261221T0108-T169-verify-deployed-e6ff429-pass.txt)) and the front flow is covered by local end-to-end tests.
- **Single PostgreSQL node on the demo host.** It is a single point of failure there; the AWS design uses Multi-AZ RDS. A host power loss was not tested (crash tests kill processes, with `synchronous_commit` on).
- **Postgres or whole-stack restarts are visible to clients** (about 14-19 s of 503 and connection errors in the chaos runs, 17 to 26 s in the latest one); only a lost replica is invisible. Money stays exact in both.
- **Failover capacity.** At 1,000 req/s offered with a replica killed, the latest chaos runs passed, but several earlier ones shed `503 Retry-After` or cross the 300 ms p99. Money stays exact. The failing runs are saved (D147, D167). Next steps, not tried for the chaos runs: the load generator on its own machine (done only for the mixed scenario, D188), PostgreSQL on its own disk or host, then 4 API replicas on more than one host.
- **One hot wallet is serialised** at roughly 400 reserves per second by design (see above).
- **Risk update lag.** Counters are applied after the money commit, so requests of one player decided while an update is in flight use the old level; the lag is bounded by the old level's velocity cap (D121). A crash no longer loses an event: it travels as an outbox row in the money transaction (D145).
- **Not repeated or not run:** load against the provider API from outside the home network, ramped until the tunnel saturates (the public runs of T61 were the web host at 5 req/s and the provider API at about 100 req/s from the home network's own public IP), a public latency run from outside the home network that passes (see above), and an AWS proof run. To close them, in that order: the full suite with k6 on a machine that does not share the CPU with the stack (only the mixed scenario was run that way, D188), with CPU and lock samples during the stalls, k6 and the latency probe from a cloud machine with a temporary provider key, and the AWS stack for a few hours.
- **k6 players are checked for internal consistency**, not against a provider expectation (k6 keeps no record of what it sent); the witness provider in the chaos runs is exact two-sided.
- **Demo only:** match outcomes come from a seeded generator, the demo operator is public, per-IP limits are per web replica, the demo players are shared and their password is public, and the es/pt translations are not reviewed by a native speaker.
- **Football only, on made-up fixtures.** More sports (T49) were not built; the UI takes generic markets, so they plug in without screen rewrites (D917).
- **Draw no bet and Asian handicap are not offered** (T50, dropped by the owner). They refund the stake or half of it, which is a new money path where a mistake is a wrong charge, so it was not built in the time available. How it would be done: add `VOID` and `HALF_WIN` / `HALF_LOSS` outcomes with an outcome table in [spec 003](specs/003-wallet-api.md) (refund and release of the hold, and liability released by the same amount), settle them inside the same PL/pgSQL transaction, then prove them with a property test over every quarter line and score, and rerun the crash and settle-storm suites against it.
- **Quality gates:** the gate does not compute react-doctor's score, which needs a remote API (see Code quality gates).
