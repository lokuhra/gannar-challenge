# Verification against the deployed server (2026-12-20/21)

Target: `https://gannar.sealwise.org` (play) and `https://gannar-backoffice.sealwise.org` (back office). Checks 1 to 6 ran on commit `afd5ab5`; the server was then redeployed with `e6ff429` (live odds floor, deploy runs the ops list, visitor page load without 401) and checks 7 and the floor were run on it (review traffic 13 of 13 and verify-deployed pass again: `*-T169-*-e6ff429-*`, `*-T169-live-floor-on-deployed-pass`, `*-T170-deployed-check-final-pass`). Everything ran from the developer PC over the public Internet with the provider key, using players created for each run (never the public demo accounts). Evidence files are in `docs/test-evidence/` (grep, do not cat).

| # | What was checked | Tool | Result | Evidence |
|---|---|---|---|---|
| 1 | Deploy of `afd5ab5`, `/health` shows the commit | `deploy-bosgame.ts` | OK | `*-T162-redeploy-bosgame-afd5ab5-pass` |
| 2 | Review-traffic: players, settle won/lost, cancel, settle before debit, parked settle, retries, conflict, burst, rules, malformed input, load, reconciliation | `review-traffic.ts` | 13 of 13 pass, p99 52 ms, 470 wallets 0 mismatches | `*-T162-review-traffic-afd5ab5-pass` |
| 3 | The brief point by point: HTTPS, keys, the brief's example, replay, 409, debit once, WON 184.00, cancel, rejection leaves balance intact, PAYOUT_MISMATCH, duplicate selection, 51 selections refused, 60 simultaneous bets on a 100.00 balance (3 accepted), back office decision with limits, rule version and stage timings, players with level and signals, active rules, rule change history, reconciliation, hold expiry after the TTL | `verify-deployed.ts` | All pass (the history answered 500 on the previous commit: T161) | `*-T162-verify-deployed-afd5ab5-*`, `*-T160-verify-deployed-1-FAIL` |
| 4 | Daily net loss limit: 250 lost bets of 100.00 stop at exactly 25,000.00 with `DAILY_LOSS_LIMIT`; balance equals opening minus losses | `verify-deployed.ts --only-daily` | Pass | `*-T159-verify-deployed-daily-limit-pass` |
| 5 | Failover with traffic running (20 cycles/s, 40 players): kill one API, one web, one cloudflared connector, all API replicas at once, PostgreSQL with SIGKILL, restart of every container | `failover-deployed.ts` | ALL HOLD: 4,092 accepted, 0 lost cycles, 40 of 40 wallets exact, nothing held | `*-T159-failover-deployed-run4-pass`; run 3 kept with the server-side SQL proof (`*-run3-script-accounting-FAIL`) |
| 6 | Public load 100 req/s for 120 s (13,000 requests) | `review-traffic.ts --rps 100` | 4,000 bets, 0 5xx, 0 429/503, p99 47 ms, 836 wallets 0 mismatches | `*-T159-public-load-100rps-120s-pass` |
| 7 | UI on the public hosts in en, es, pt: pages, odds in the slip, locale switch, `lang`, console, accessibility (axe), 390 px width; back office read-only | Playwright | 9 active tests pass; bet flows are `fixme` there (no allowed account) and covered locally | `*-T167-deployed-check-run4*` |
| 8 | HTTP to HTTPS redirect, only for the two hostnames (Cloudflare Redirect Rule, 308 keeps method and query); API traffic is not challenged (existing Skip rule, no Bot Fight Mode, no managed WAF, no rate limiting) | `curl` | 308 on both hosts, also for POST; `https` 200 without loop | this document |

## Redeploy 57d6997 (2026-12-21, T171 UI fixes, T173 replica warm-up, T173b pool keepalive)

Review traffic 13 of 13 (p99 59 ms, 949 wallets, 0 mismatches), verify-deployed ALL PASSED, deployed UI check 12 passed and 3 bet tests skipped, live floor by hand (live 1.04 rejected, live 1.05 and pre-match 1.04 accepted). The api log shows the warm-up: 39 dry runs, 0 failures, 503 ms. Evidence `*-T175-*-57d6997-*`. The failover run and the public load were not repeated on this commit.

## Redeploy e446582 (2026-12-21, T177 Swagger UI and page description)

Review traffic 13 of 13 (400 bets, p99 48 ms, no 5xx, 1000 wallets with 0 mismatches) and verify-deployed ALL PASSED (`--skip-daily`). `/docs`, `/docs/json`, `/openapi.yaml` and the Swagger assets answer 200 on the player host. Evidence `*-T180-*-e446582-*`. The deployed UI check, the failover run and the public load were not repeated on this commit.

## Redeploy 7f56b0c (2026-12-21, T179 Lighthouse work)

Review traffic 13 of 13 (400 bets, p99 38 ms), verify-deployed ALL PASSED (`--skip-daily`), deployed UI check 12 passed and 3 bet tests skipped. Lighthouse 12.8.2 on the public URLs, median of 3 runs: performance desktop 100 on `/`, `/live`, `/login` and the back office login; mobile 89, 90, 90 and 97; accessibility, best practices and SEO 100 everywhere. Evidence `*-T181-*-7f56b0c-*`. The failover run and the public load were not repeated on this commit.

## Redeploy 85fe4b8 (2026-12-21, T182 polyfills and on-demand menus)

Review traffic 13 of 13 (400 bets, p99 77 ms), verify-deployed ALL PASSED (`--skip-daily`), deployed UI check 12 passed and 3 bet tests skipped. Evidence `*-T183-*-85fe4b8-*`. The failover run and the public load were not repeated on this commit; Lighthouse is measured by the owner.

## What the failover run shows

- One API, one web, or the whole stack restarted: no failed request seen by the player (retries with the same ids returned the stored answer).
- One cloudflared connector down: `/health` recovered in about 5 s (the other connector carries the traffic); 81 repeated requests, none failed at the end.
- All three API replicas down: a total outage for as long as they are down (nothing can answer); requests were repeated with the same ids and resolved when the replicas came back; no double charge.
- PostgreSQL killed with SIGKILL: recovered, 59 repeated requests, no money lost.
- In the earlier run the outage was longer than the 120 s hold TTL, so 144 holds expired before their debit could arrive: the money was released, never charged (SQL proof in the run 3 evidence: 3,872 holds, 3,728 debits, 144 releases, no bet with two debits, 40 of 40 wallets equal to opening minus settled stakes).

## Limits found (stated, not hidden)

1. `docker kill` counts as a manual stop for the restart policy `unless-stopped`: killed containers stay down until started (the test script started them, as an operator would). A real crash (process exit, out of memory) is restarted by Docker; this run does not prove that path.
2. With every API replica down there is no service; the single host is one failure domain (the AWS diagram shows the production design).
3. (Closed) Visitor page loads used to answer 401 on `/api/player/me` three times; T168 changed it to 200 and the deployed check on `e6ff429` shows no console error and no failed request (T170).
4. The bet flow from the front on the public site was not repeated here (no allowed account); the API path of the same flow is check 3, and the front flow is covered by local e2e.

## Cloudflare change (done by the owner's Cloudflare agent, verified here)

Redirect Rule `Redirect HTTP to HTTPS for GANNAR hosts` (rule id `057899442ea541388ec383fae12d0ec9`, ruleset `a48ac1a96a58448a9173abfabc730acb`), expression `(http.host in {"gannar.sealwise.org" "gannar-backoffice.sealwise.org"} and not ssl)`, 308 to `https://` + host + path, query preserved. To undo: delete the rule in Rules > Redirect Rules.

## The 217 dead letters on the back office overview

All 217 are `SETTLE` commands with reason `REFUSED_RESULT` on 2026-12-21, and every one is for a bet in state `EXPIRED`. They come from two runs of the failover test (T159): 144 for reserves `R-fo-mxwj62a1-*` (run 3, exactly its 144 expired holds) and 73 for `R-fo-mxwi6378-*` (the earlier run that hung while the API replicas were down). That run left the API and PostgreSQL down longer than the 120 s hold TTL, so 144+ holds expired, and its script (before it was fixed) still sent the settle of those bets. The server refused each settle and parked it with its payload, as spec 003 says for a result that will never be applied; no money moved. The table is append-only, so the rows stay as the visible proof that the refusal path works.
