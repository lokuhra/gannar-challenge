# The brief, line by line (2026-12-21)

Source: `prueba-tecnica-senior-fullstack-developer-gannar-req-2026-0010.pdf` (not part of the public copy; 5 pages, text extracted with pdftotext). Status: **Met** (with evidence), **Partly**, **Open** (not done). Figures come from `docs/test-evidence/`; deployed commit `85fe4b8` (review traffic 13 of 13 and verify-deployed all passed on it, `docs/test-evidence/*-T183-*-85fe4b8-*`; the `T169` runs cited below were made on `e6ff429`). Runs against the deployed server are summarised in `docs/deployed-verification.md`; "`T169-verify`" below is `docs/test-evidence/20261221T0108-T169-verify-deployed-e6ff429-pass.txt`, "`T169-traffic`" is `20261221T0106-T169-review-traffic-e6ff429-pass.txt` and "`T159-failover`" is `20261221T0037-T159-failover-deployed-run4-pass.txt` (made on `afd5ab5`, before the last redeploy).

## Page 1: deadline and delivery

| Brief says | Status | Evidence / what is left |
|---|---|---|
| Plazo: 3 días calendario | **Open: check the clock** | The brief is dated 2026-12-17; today is 2026-12-21. The owner knows when the countdown started |
| Entrega: repositorio y demo | **Partly** | Demo is live; the repository is not published (see page 4) |
| Revisión: llamada de 60 minutos | n/a | After approval |

## Page 2: what to build

| Brief says | Status | Evidence / what is left |
|---|---|---|
| Decide in real time whether to accept a bet | **Met** | `reserve`: `specs/003`, `docs/test-evidence/*T150-suite-1000*` |
| Define how to calculate risk, signals, levels, when to reject and why | **Met** | `specs/002`, `docs/risk-justification.md`, `docs/risk-signal-hits.md`; README "Risk model" |
| Operator adjusts limits without deploying code | **Met** | Back office Rules, versioned, hot reload; `T169-traffic` "rules" passes on the public URL. The live odds floor was published on the server as rule set version 3 (`20261221T0110-T169-live-floor-on-deployed-pass.txt`, D182) |
| Operator consults decisions and change history | **Met** | Back office Decisions, Rules history (`rule_audit`); on the deployed server the decision list, one explanation and the change history answer (`T169-verify`, section D) |
| Concurrency: over 1,000 req/s, same player in the same millisecond | **Met on the developer PC; 1,200 not held** | 1,000 req/s 5 min all thresholds pass (p99 reserve 90.8 ms), and 3 of 3 with k6 on a second machine (D188). 1,200: 1 of 2 with k6 on the same PC, 0 of 3 with k6 on the second machine. 1,050: 3 of 3 pass with k6 on the second machine (D190). `same-player-burst` passes |
| Retries after 2 s, after a reply, after a restart | **Met** | `retry-storm` passes; `crash-mid-batch`; chaos "re-sent answered calls get the stored response"; on the deployed server 442 repeated requests during the failover run, 40 of 40 wallets exact (`T159-failover`) |
| Out-of-order results, up to 20,000 in a minute, settle before debit | **Met** | `settle-storm` passes (500 req/s, 20,000/min); `review-traffic` "settle-before-debit", "parked" pass |
| Player front: a match and its odds, bet, same flow reserve/debit/settle | **Met** | Front with 10 live matches, slip with up to 3 matches (accumulator), `e2e` 147 passed, 15 skipped (`20261221T1102-T182-e2e-pass.txt`) |
| Activity simulator: players, bets, amounts, frequency, results | **Met** | `apps/simulator`, started from the back office Overview |
| Back office: risk per player, level, signals, requests analysed, decision per bet, adjust rules, history | **Met** | `apps/web` back office |
| Simulated balances and activity | **Met** | |
| GANNAR colours, typography and components in front and back office | **Met, judged by eye** | `docs/design-tokens.md`; the owner compared with gannar.com several times |

## Page 3: API and guarantees

| Brief says | Status | Evidence / what is left |
|---|---|---|
| Node.js + TypeScript + PostgreSQL, panel in React/Next.js, other pieces justified | **Met** | NestJS/Fastify, Next.js 16; extras justified in `docs/decisions.md` (D006, D007, D004) |
| Four operations reserve, debit, settle, cancel | **Met** | `contracts/openapi.yaml`; the brief's example body is the first example of ReserveRequest |
| Rejected bets leave the balance intact | **Met** | Test `reserve` + reconciliation; video script shows it |
| Balance never negative, risk rules kept under concurrency | **Met** | Reconciliation clean after every run (0 negative, 0 breaches), including the public URL |
| Retries do not duplicate money movements | **Met** | `0 duplicated (bet, kind) pairs` in every reconciliation |
| Results kept even if the service fails while processing | **Met** | `crash-mid-batch` pass; parked inbox |
| p99 < 300 ms at 1,000 req/s | **Met on a 16-core PC; not on the demo server** | PC: p99 90.8 ms; 3 of 3 runs pass with k6 on a second machine (D188). The demo host (4 cores) sustains about 200 to 300 req/s (measured on an older commit) |

## Page 4: deployment and deliverables

| Brief says | Status | Evidence / what is left |
|---|---|---|
| Deploy on any platform; keeps answering if an instance falls | **Met** | 3 API replicas behind Caddy; local replica kills: 100% success. On the deployed server, one API, one web or one tunnel connector killed under traffic: no cycle lost (`T159-failover`). Limits: all API replicas down is an outage; containers killed with `docker kill` stayed down until started (a self-crash restart is not proven); one physical host, so a host failure is an outage |
| Log enough to explain a rejection and where response time goes | **Met** | Decision explanation (every limit checked) and stage timings stored per decision, `/metrics`; read back from the deployed server, with compared values and `timings` (`T169-verify`, section D) |
| They generate traffic and restart the service while it runs | **Partly** | On the deployed server: restart of every container and PostgreSQL SIGKILL under 20 cycles/s, 4,092 accepted, 0 lost (`T159-failover`); requests fail and must be repeated with the same ids while PostgreSQL or every API replica is down. Locally a whole-stack restart failed 27.6% of k6 requests. Public load: 100 req/s for 120 s, p99 47 ms, no 429/503 (`20261221T0038-T159-public-load-100rps-120s-pass.txt`). Above the demo host's capacity the API answers 503 `Retry-After`, never a money error |
| Public HTTPS URL, front and back office | **Met** | https://gannar.sealwise.org and https://gannar-backoffice.sealwise.org; on `85fe4b8` review traffic 13/13 and verify-deployed all pass (`*-T183-*`), UI walk in en/es/pt `20261221T1114-T183-deployed-ui-85fe4b8-pass.txt`; plain HTTP answers 308 (`T169-verify`, on `e6ff429`) |
| Public repository with commit history | **Open** | No remote exists. The history is ready. Decisions in `docs/publish-check.md` P1 to P8 (third-party screenshots, the PDF, skills without licence, personal names, work e-mail) |
| Two diagrams (components, whole journey, failures; AWS production with justification) | **Met** | `docs/diagrams/01-system.md`, `02-aws-production.md` (draw.io, PNG, SVG). AWS deployment is optional and not done |
| README: how to run, risk rules and levels, decisions and alternatives, assumptions, monthly AWS cost | **Met** | `README.md` and `README.es.md`; $1,742.50/month us-east-1, $2,728.94 sa-east-1 (`docs/aws-cost.md`) |
| README says what is missing and how to solve it, assumptions | **Met** | "Known limitations", "Assumptions" |
| Load test and its results | **Met** | `loadtest/` (k6), `docs/test-evidence/` |
| AI.md: tools, useful prompts, discarded answers, verification | **Met** | `AI.md`, `docs/ai-log.md` |
| Video up to 5 minutes (bet from the front, simulator, rejection with intact balance, back office explaining risk level) | **Open** | Script and checklist ready (`docs/video-script.md`); the owner records it |

## Page 5: how it is judged

| Rubric area | Points | Our self-check (`docs/self-check.md`) |
|---|---|---|
| Money consistency under load and crashes | 25 | Strong: reconciliation clean in every run, crash and chaos |
| Risk detection, rules, levels, justification | 20 | Strong; weak spot: false-positive rate not supported by data (`docs/risk-justification.md`) |
| Infrastructure and diagrams | 15 | AWS not deployed (optional) |
| Measured performance | 15 | 1,000 met; above 1,000 not shown to be stable; demo host far below the PC |
| Front, simulator, back office in GANNAR style | 10 | Met |
| Judgement, decisions, alternatives, AI | 10 | Met (decisions D001 to D189, lane B D900 to D956) |
| Code quality and tests | 5 | Met (api 889 tests, web 593, `20261221T1105-T182-main-merge-check-pass.txt`; e2e 147; doctors green, `20261221T1106-T182-quality-doctors-pass.txt`) |

Approval conditions: a duplicated charge, a negative balance or a broken risk rule in review traffic blocks approval. None in any run so far (0 duplicated, 0 negative, 0 breaches); the daily loss limit, the accumulator and the decision counter were each reviewed by an independent reader before merging. On the deployed server the daily limit stops a player at exactly 25,000.00 (`20261221T0043-T159-verify-deployed-daily-limit-pass.txt`).

## What is left

1. **Publish the repository** (owner's decision on P1 to P8 and explicit OK; no remote exists).
2. **Record the video** (owner; after the last deploy, with the updated figures in the script).
3. **Send the provider key** to the reviewers with the delivery (owner).
4. Optional: AWS deployment (not required), an unexplained 1,200 req/s edge.
