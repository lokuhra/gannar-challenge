# T158a (lane A): refresh the delivery documents with what is proven on the deployed server

DOCUMENTS ONLY while the supervisor measures: do NOT run tests, builds, k6, docker or anything heavy, and do not touch `apps/` or `loadtest/` code. Read files, edit documents. Edit files only with Edit and Write. `git merge main` first.

Facts and sources (every figure must name its evidence file in `docs/test-evidence/`; grep them, never print them whole):
- Deployed commit `e6ff429` on https://gannar.sealwise.org: `*-T169-review-traffic-e6ff429-pass` (13 of 13), `*-T169-verify-deployed-e6ff429-pass`, `*-T169-live-floor-on-deployed-pass`.
- Failover on the deployed server: `*-T159-failover-deployed-run4-pass` (ALL HOLD) and run 3 with the server-side SQL proof.
- Public load 100 req/s: `*-T159-public-load-100rps-120s-pass`. Daily limit: `*-T159-verify-deployed-daily-limit-pass`.
- UI on the deployed hosts: `*-T170-deployed-check-final-pass`. Cloudflare redirect: see `docs/deployed-verification.md`.
- Everything is summarised in `docs/deployed-verification.md` (written by the supervisor; read it first).

Do:
1. `README.md` and `README.es.md`: update "Results at a glance" and the sections on verification, infrastructure and "what is missing" with the deployed-server results and their limits (docker kill does not restart; all API replicas down means no service; the single host is one failure domain; 217 dead letters on the production overview come from the failover test; the live odds floor 1.05, D182, and how the deploy publishes it). Keep both languages equal in content. No new claims without evidence.
2. `docs/brief-compliance.md`: update every row the new evidence changes (keeps answering when an instance falls; logs explain a rejection; rules adjustable without deploy; history), each row with its evidence file.
3. `docs/self-check.md`: update the evidence column only. Do NOT change any score: the supervisor re-judges them after the measurements.
4. `AI.md`: add the entries for this session's work as the file's format requires (independent reviews that returned NO-GO and what they caught: reset erasing the floor, visitor-set high floor kept by the reset; the failover accounting mistake and the SQL proof). Honest, specific, short.
5. Check links with `node scripts/check-links.ts` only if it takes seconds (it reads files only). Commit and report the list of changed files.
