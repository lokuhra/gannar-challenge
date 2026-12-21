# T179: Lighthouse, performance first (lane B, loop)

Start with `git merge main` in your worktree. Edit files only with Edit and Write. No push, no deploy.

## Goal

Lighthouse on the production build of `apps/web`, mobile and desktop presets, pages `/`, `/live`, `/login`, `/backoffice/login`. Target 100 in every category; performance is the priority.

## Baseline (public site, 2026-12-21, one run each)

`docs/test-evidence/*T177-lighthouse-baseline*`. Performance desktop / mobile: `/` 97/77, `/live` 99/75, `/login` 85/81, back office login 99/94. Accessibility 100. Best practices 96 (Cloudflare beacon blocked by the CSP: owner's setting, not yours, and it does not appear locally). SEO 91 (missing description, already fixed in `main`).

Observed on mobile: TBT 440 to 860 ms, mostly React hydrating about 1,300 elements; about 125 KiB of JavaScript unused at load; 24 KiB of legacy JavaScript; the LCP element is static text with 2 to 2.7 s of render delay (cause not identified).

Correction, measured on `e446582` (`*T180-lighthouse*`): SEO is 100 and the Cloudflare beacon is gone. Best practices is still 96 on the player pages because of a CSP eval violation: `zod` 4 probes `Function("")` at load. Fix it first with `z.config({ jitless: true })` on the client, before any client schema runs; never by allowing `unsafe-eval`.

Also reported by the owner's newer Lighthouse (DevTools, 2026-12-21): network dependency tree, render-blocking requests, legacy JavaScript (14 KiB), unused JavaScript (148 KiB), back/forward cache blocked (5 reasons), 4 long tasks. Check these too; do not drop `no-store` or weaken the CSP for the cache one.

## How to measure (locally, never against production in the loop)

- Stack: `docker compose -f infra/dev/docker-compose.stack.yml --profile web up -d --build --wait`.
- Lighthouse 12.8.2 in `mcr.microsoft.com/playwright:v1.65.1-noble` with `--network=container:gannar-stack-caddy-1` against `http://localhost:8080`. Put the runner in `scripts/` so anyone can repeat it, and save every measurement with `node scripts/evidence.ts T179 <name> -- <command>`.
- 3 runs per page and preset; report the median. A single run is not evidence.
- Do not measure while anything else heavy runs on the PC.

## Each iteration

Keep iterating by yourself without waiting for anyone, at most 20 iterations, until "Done" below is true.

1. Take the worst performance score and find its cause in the report (LCP phases, long tasks, bundle). Do not guess.
2. One change. Follow `conventions/13` (test first where behaviour changes).
3. Quick check only: `scripts\pnpm.cmd --filter web typecheck`, `--filter web lint` and the unit tests related to the files touched.
4. Rebuild and measure only the page and preset you are working on (3 runs; give `scripts/lighthouse.ts` a filter if it has none). Keep the change only if that median improves; otherwise revert it. Measure all pages and both presets only every fifth kept change and at the end.
5. Commit on your branch and append one line to the loop log in `IMPLEMENTATION_PLAN.md`: change, before, after.

## Never

- Remove or hide a feature, a match, a language or an accessibility behaviour to gain points.
- Detect Lighthouse, a bot or a user agent, or serve it different content.
- Loosen the CSP or any security header, or weaken a test.
- Touch `apps/api`, migrations or `contracts/`.

## At the end, once

Before reporting: `scripts\pnpm.cmd -r typecheck`, `-r lint`, `-r test`, react-doctor with no findings (`--no-telemetry`) and the whole e2e suite, saved as evidence. If something fails, find the change that caused it (one commit per change), fix or revert it, measure again and re-run. The supervisor does not merge a branch without this.

## Done

Either every median is 100 (performance included), or three iterations in a row gain nothing: then write what is left and why in `docs/lighthouse.md` with the final table. Only in one of those two cases output `<promise>LIGHTHOUSE DONE</promise>`. Report to the supervisor what changed and the medians before and after.
