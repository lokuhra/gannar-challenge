# Demo video script (T44) - target 4:50, hard limit 5:00

Audience: GANNAR reviewers. Language: English narration, UI left in English. Draft for supervisor review; every number below comes from a saved run in `docs/test-evidence/` (file named in each scene).

## Before recording (not on camera)

| Item | How |
|---|---|
| Public URL | `<PUBLIC_URL>` = the deployed front + back office (T46). The script also works on the local stack at `http://localhost:8080` (`node scripts/smoke.ts` brings it up). |
| Tabs, in this order | 1 diagram 1 (`docs/diagrams/01-system.md`, rendered SVG `01-system-1.svg`); 2 `<PUBLIC_URL>/` (player); 3 `<PUBLIC_URL>/backoffice/login`; 4 diagram 2 (`docs/diagrams/02-aws-production.svg`); 5 `docs/aws-cost.md`; 6 evidence files listed in scenes 5 and 6. |
| Terminal | One window, font size 18+, already in the repo root. |
| State | Fresh browser profile (new demo player, balance 1,000.00). Rule set at the baseline (the hourly demo reset restores it; if unsure, start from the Rules history page). |
| Seed | Every simulator command uses `--seed 7`, so the profile traffic is the same on every take. |
| Screen | 1080p, browser zoom 110%, locale `en`. Cut dead time (page loads) in editing; do not speed up numbers on screen. |

## Timeline

| Time | Scene | On screen |
|---|---|---|
| 0:00-0:35 | 1. Problem and architecture | Diagram 1 |
| 0:35-1:25 | 2. Player front: accepted and rejected bets | `/` |
| 1:25-2:00 | 3. Simulator creates risky profiles | Back office overview, simulation panel |
| 2:00-3:20 | 4. Back office: flagged player, explanations, live rule edit | `/backoffice/*` |
| 3:20-4:00 | 5. Money guarantees: crash test and reconciliation | Evidence files, back office overview |
| 4:00-4:25 | 6. k6 numbers | Evidence file |
| 4:25-4:50 | 7. AWS diagram and cost | Diagram 2, cost table |
| 4:50-5:00 | 8. AI usage and close | `AI.md` |

---

## Scene 1 - Problem and architecture (0:00-0:35)

**On screen:** diagram 1, component view (`01-system-1.svg`). Point with the cursor along the path while talking.

**Say:**
"A betting provider sends us bets in real time. For each one we must decide in milliseconds whether to accept it, cap how much the house can lose, and keep every balance exact, even with retries, results that arrive before the debit, and crashes. The provider calls reserve, debit and settle on a NestJS API. Three API replicas sit behind Caddy, PostgreSQL holds the truth. The decision and the money movement commit in one database transaction under the wallet's row lock, so two concurrent bets can never overspend, and every operation is idempotent by key."

## Scene 2 - Player front (0:35-1:25)

**On screen / clicks:**
1. Switch to tab 2 (`<PUBLIC_URL>/`). Point at the demo banner ("simulated money") and the balance: **1,000.00**.
2. Click one selection (for example the home win of the first market), then a second selection from another market. The bet slip shows total odds and potential payout.
3. Type stake `20.00` in the Stake field. Click **Place bet**. The slip shows **Bet accepted**; the balance becomes **980.00**; the bet appears under **Open bets**.
4. Remove the selections (the remove button on each) and pick one selection. Type stake `600.00`. Click **Place bet**. The slip shows **Bet rejected**, the reason **The stake is above the maximum**, and **Your balance was not changed**. Point at the balance, still **980.00**.
5. Optional, only if time allows: click **Finish match** to settle the open bet. Cut it if past 1:25.

**Say:**
"This is the player front. The odds and payout come from the server, never from the browser. I place 20 on a two-leg bet: reserve, then debit, accepted, balance drops by exactly the stake. Now a stake of 600, above the 500 cap. The risk engine rejects it with a readable reason, and the balance is untouched: a rejection never moves money, and the reason is stored so the back office can explain it later."

*(Verify on the build: the demo player opens with 1,000.00 (`DEMO_OPENING_BALANCE`); the 500.00 cap is the LOW-level base `maxStake`, `specs/002`.)*

## Scene 3 - Simulator creates risky profiles (1:25-2:00)

**On screen / clicks:**
1. Switch to tab 3, click **Enter as operator** (demo credentials are shown on the login page).
2. On **Overview**, scroll to the **Traffic simulator** panel.
3. Set Requests per second `50`, Duration `30`, Players `60`. In **Profile mix** give weight to the risky profiles, for example `casual=2, sharp=2, bot=2, prober=2, chaser=2` (blank = default mix). Tick **Chaos mode**. Click **Start simulation**.
4. While it runs, point at **Requests sent**, then at **Live decisions** and **Accepted vs rejected**.

**Say:**
"The simulator is also a CLI, with a seeded generator so the traffic is reproducible. It creates six kinds of players: casual, high roller, sharp, bot, prober and chaser. Chaos mode duplicates requests, re-sends after two seconds and sends the settlement before the debit, the way a real provider misbehaves. I start it from the back office, 50 requests a second for 30 seconds."

**Alternative (terminal, same traffic):** `node apps/simulator/src/cli.ts --base-url <PUBLIC_URL_OR_LOCAL> --provider-key <KEY> --seed 7 --rate 50 --duration 30 --players 60 --mix casual=2,sharp=2,bot=2,prober=2,chaser=2 --chaos` (run through the container toolchain, `scripts\pnpm.cmd --filter simulator start -- <same flags>`). It prints requests, accepted, rejected by reason, replays, p50/p95/p99 and the reconciliation check. Use the terminal version if the public simulation control is disabled.

## Scene 4 - Back office: flagged player, explanation, live rule edit (2:00-3:20)

**On screen / clicks:**
1. When the simulation shows **Finished**, point at **Reconciliation: Balances match**.
2. Click **Players** in the sidebar. Tick **Only risky players** (or sort by **Score**). A row shows a level badge (**High** or **Blocked**, text plus color), score, top signals and **Requests analysed**.
3. Click a bot or prober row. In **Signal breakdown** show each signal with **Value** against **Threshold** and its points (for example `BURST_CADENCE`: value vs threshold). Show **Effective limits** (base limit times the level multiplier) and **Level history**.
4. Click **Decisions**. Filter **Decision** = Rejected, then open **View explanation** on one rejection. Show **Limit checks** (value, limit, passed or failed), **Signals**, **Rule set version** and **Stage timings**.
5. Click **Rules**. Under **Limits** change **Maximum stake** from `500.00` to `50.00`. Type the reason `Demo: lower the stake cap`. Click **Publish rule set**. The toast says **Rule set published**; the version goes up by one.
6. Switch to tab 2 (player front), pick a selection, stake `100.00`, **Place bet**. It is now rejected with **The stake is above the maximum**, with no reload and no restart.
7. Back in **Rules**, open **History**. The new row shows author `operator`, the reason and the diff (Before `500.00`, After `50.00`). Optional: restore `500.00` with reason `Demo: restore` to leave the system clean.

**Say:**
"Here the operator sees why a player is risky. Each risky player has a score built from signals: the bot trips burst cadence, the prober trips limit probing. Every signal shows its value against its threshold. The score maps to a level and the level scales the limits: Medium halves them, High cuts them to a fifth, Blocked refuses everything, and de-escalation waits for a fifteen-minute cool-down so a player cannot probe the boundary. Each decision stores its explanation: which limits were checked, which signals fired, which rule-set version applied and how long each stage took. Rules are data, not code. I lower the maximum stake from 500 to 50, with a mandatory reason. Every API replica picks it up through Postgres notifications, and the very next bet of 100 is rejected. The history keeps who changed what, when and why. A viewer account cannot do this; the API returns 403."

## Scene 5 - Money guarantees: crash test and reconciliation (3:20-4:00)

**On screen / clicks:**
1. Overview tab in the back office: point at **Reconciliation: Balanced** and **Dead letters: 0**.
2. Open `docs/test-evidence/20261218T1115-T15-crash-mid-batch.md` (tab 6). Scroll to **Verdict** and then **Red (`--naive`)**.
3. Open `docs/test-evidence/20261218T1349-T17-chaos-pass.txt` and scroll to the `ok ...` lines (two-sided reconciliation, `0 of 950 players differ`).
4. Optional live command (about 60 s, only if you can cut the wait): `node loadtest/chaos/crash-mid-batch.ts` on the running stack.

**Say:**
"The rule is that money is exactly-once. The crash test sends a batch of 20,000 results, 30% before their debit, then kills all three API replicas, and separately kills Postgres, in the middle of it. The provider re-sends what got no answer with the same keys. Result: every re-send answered with the stored response, all 20,000 bets settled once, payouts 41,535.30, exactly what the provider expects, no negative balance, and the reconciliation is clean. To prove the test can fail, here is the same run with the idempotency guard removed: 613 bets paid twice. Notice that our own reconciliation still said OK in that run, because ledger and wallets agree with each other, which is why we also compare against the provider's expectation. The same checks hold while replicas are killed under load: zero of 950 players differ."

Numbers to read from the files: crash test, 20,000 settles + 6,000 late debits, 2,467 unanswered calls resolved in one replay round, 0 left; chaos, 100% success of 58,022 requests through three replica kills, recovery 0.0 s.

## Scene 6 - k6 numbers (4:00-4:25)

**On screen:** open `docs/test-evidence/20261218T1500-T16-k6-final-pass.txt` (final line `ALL SCENARIOS PASSED`), then `20261218T1452-T16-reserve-1000rps.md` for the latency table.

**Say:**
"Load, measured with k6 on a local three-replica stack: 1,000 requests a second for five minutes, almost 300,000 requests, zero server errors. Reserve latency p50 8.7 milliseconds, p99 64 milliseconds; debit p99 21. Fifty simultaneous bets on one player never overdraw: at most ten accepted. A retry storm sending everything three times applies nothing twice. 20,000 settlements per minute: p99 under 300 milliseconds. Reconciliation is clean after each of the four scenarios. These are local numbers; the README also reports the public path through the tunnel."

Numbers: `reserve-1000rps` 299,968 requests at 995.8/s, p99 reserve 64.4 ms, debit 21.3 ms; `same-player-burst` overdrafts 0; `retry-storm` double_applied 0 (reserve p99 31.6 ms); `settle-storm` 20,000 settles/min passed.

## Scene 7 - AWS diagram and cost (4:25-4:50)

**On screen:** diagram 2 (`02-aws-production.svg`), then the Total row of `docs/aws-cost.md`.

**Say:**
"For production on AWS: CloudFront and WAF at the edge, an ALB over Fargate tasks in three availability zones, RDS PostgreSQL Multi-AZ with a proxy, no NAT gateway, private endpoints instead. This removes the single database node of the demo deployment. On-demand cost with public prices read on December 17th: about 1,734 dollars a month in us-east-1, about 2,720 in sa-east-1, with every assumption listed."

## Scene 8 - AI usage and close (4:50-5:00)

**On screen:** `AI.md`, first screen.

**Say:**
"AI wrote most of the code under my specs and decisions, with red-then-green tests saved as evidence for every task, and a human review of the money paths. Everything here is in the repository. Thank you."

---

## Notes for the supervisor

- **Public URL** and the exact `PROVIDER_API_KEY` for the optional CLI are not in this repo; fill `<PUBLIC_URL>` after T46. Nothing in the script needs the key unless the CLI alternative is used.
- **Unverified on the live build (I did not run the apps):** exact button labels come from `packages/i18n/messages/en.json`; the position of the simulation panel (Overview) from `apps/web/features/backoffice/overview-page.tsx`; which player the simulator makes "risky" in 30 s depends on the seed, so do a rehearsal take with `--seed 7` and write down which player to open in scene 4 (the first flagged row is acceptable).
- Whether the public deployment keeps the simulation control enabled is a deploy decision; the CLI alternative is given in scene 3.
- The task text also mentions a seed script for a reproducible demo; this file only fixes the simulator seed (`--seed 7`). A separate seed script is not created here.
- Timing: sum of scenes is 4:50-5:00; if over, cut scene 2 step 5 (Finish match) and scene 5 step 4.
