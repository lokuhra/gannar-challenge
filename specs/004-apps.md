# 004 - Apps: player front, simulator, back office

**Status:** Approved (supervisor decision) · **Date:** 2026-12-17 · **Tasks:** T20-T28 (lane B) and T08 (lane A API)

## Goal
Three user-facing pieces in GANNAR style (`docs/design-tokens.md`), all i18n `en`/`es`/`pt`, all in one Next.js app (front at `/`, back office at `/backoffice`) plus a CLI simulator. Stack in `conventions/11-stack.md` (Tailwind v4, shadcn/Radix, lucide-react, TanStack Query, Zustand, next-intl).

## Player front (`/`)
- Shows a generated match (teams, markets) with decimal odds from the demo API (`GET /demo/match`, new match and odds on reload); live flag per market.
- Bet slip with one selection (a single) or up to **3 selections of different matches** (an accumulator, T136, see D949), combined odds, stake input, potential payout, remove one and clear; see "Accumulator" below. Five fixed demo players `player1`..`player5` with no sign-up (D924): browsing is open, picking an odd or placing a bet needs a login (JWT in a `__Host-player_session` cookie), so a player acts only on their own wallet. Odds, payout and settle result are computed server-side, never taken from the browser.
- Placing a bet runs the **provider flow through server routes** (the API key never reaches the browser): `reserve` -> if accepted `debit` -> show accepted; if rejected show the localized reason and the **unchanged balance**. A "Finish match" action triggers `settle` for open bets (win/lose from the demo API).
- Locale switcher (en/es/pt) persisted in a cookie; balance and odds formatted with `Intl`.

### Accumulator (T136, asked by the owner, see D949)
- **One selection per match.** Outcomes of one match are correlated, so multiplying their odds would give the player an edge. In the browser a pick of a match already in the slip replaces that match's pick; the BFF answers `VALIDATION_FAILED` to two legs of one match and the wallet rejects them (`SAME_EVENT_LEGS`, `DUPLICATE_SELECTION`). A fourth match is refused with a message.
- **Server-side.** Each leg is priced from the API's match; combined odds, payout and result are computed on the server. The price guard, the other-fixture guard (D948) and `EVENT_CLOSED` apply to every leg: one refused leg refuses the whole bet and moves no money.
- **Result.** The bet wins only if every leg wins. "Finish match" of an accumulator finishes all its matches and settles it once.
- **Void or cancelled.** `settle` VOID and `cancel` apply to the whole bet and return the stake (spec 003). There is no per-leg void: a provider that voids one leg settles `WON` with a smaller payout (at most `potentialPayout`), or `VOID`. The demo matches are never voided.
- **Shown** leg by leg in open bets, in the history and in the back office decision detail.

## Simulator (`apps/simulator`, CLI and a "start simulation" control in the back office)
- Generates players with profiles: `casual`, `high_roller`, `sharp` (wins too much), `bot` (bursts), `prober` (stakes just under caps), `chaser` (escalating stakes after losses).
- Drives the real provider API with configurable rate, duration, retry behaviour (duplicate sends, resend after 2 s, resend after response), out-of-order results (settle before debit) and a **match-end mode of 20,000 results per minute**. Seeded RNG: the same seed gives the same traffic.
- Prints a summary (requests, accepted, rejected by reason, replays, p50/p95/p99) and a final reconciliation check against the API.

## Back office (`/backoffice`)
- Operator login (session cookie), roles `viewer` and `operator` (only operator edits rules). **Reviewer-friendly:** the login page shows the demo credentials of both roles and two one-click "Enter as operator / as viewer" buttons, so whoever evaluates the public URL never gets stuck.
- **Players:** table with risk yes/no, level badge (text + color), score, top signals, requests analysed, balance, exposure; detail page with the signal breakdown (value vs threshold) and bet list.
- **Decisions:** per-bet decision with filters (player, decision, reason code, time); detail shows the explanation (limit checks, signals, rule-set version, per-stage timings).
- **Rules:** form with the current rule set (limits, multipliers, thresholds), required reason on save, validation errors per field; **history** with diff and author; operator override of a player's level.
- **Overview:** requests per second, accept/reject split, p99 from `/metrics`, reconciliation status, dead-letter count.
- **API side (T12, autonomous decision, see D112):** session cookie `__Host-bo_session` (HttpOnly, Secure, SameSite=Strict, 8 h, only its SHA-256 stored), argon2id passwords, login rate limited (5 failures per client and account, 30 attempts per client, per minute), deny by default (a route without allowed roles refuses everybody), viewer gets 403 on publish and override before any validation. Login attempts are counted in Postgres so all replicas share them (autonomous decision, see D125). With `DEMO_RESET_INTERVAL` set (production: 3600 s) the baseline rule set is restored and every override cleared hourly, audited as `demo-reset` (see D126). Demo match outcomes are drawn under `DEMO_RESULT_SECRET`, not from the match id alone (see D127). The demo accounts `operator`/`operator-demo` and `viewer`/`viewer-demo` are created by a migration. Until `/metrics` exists, p99 is computed from the stored per-decision timings of the last minute.

## Acceptance criteria
- **CA-1:** The three locales have identical keys and every UI string comes from i18n - `packages/i18n/test/keys.test.ts`, `apps/web/test/no-literals.test.ts`
- **CA-2:** Player places an accepted bet end to end; balance drops by the stake and the bet shows accepted - `apps/web/e2e/place-bet.spec.ts`
- **CA-3:** A rejected bet shows the localized reason and the balance is unchanged - `apps/web/e2e/rejected-bet.spec.ts`
- **CA-4:** Back office shows risk level, signals and requests analysed for a risky simulated player - `apps/web/e2e/backoffice-risk.spec.ts`
- **CA-5:** Operator edits a limit, the next bet follows the new rule, and the history lists the change with reason and author - `apps/web/e2e/rules-edit.spec.ts`
- **CA-6:** Viewer cannot edit rules (UI hidden and API 403) - `apps/web/e2e/roles.spec.ts`
- **CA-7:** Simulator with a fixed seed produces identical request sequences; summary and reconciliation are printed - `apps/simulator/test/determinism.test.ts`
- **CA-8:** Simulator duplicates and reorders requests and the end reconciliation still holds - `apps/simulator/test/chaos-mode.test.ts`
- **CA-9:** Keyboard-only use of the bet slip and the rules form; labels on all controls; AA contrast - `apps/web/e2e/a11y.spec.ts`
- **CA-10:** Components use only tokens from `packages/ui` - `packages/ui/test/tokens.test.ts`
- **CA-11:** A pick the match no longer offers (or has suspended) is said so in the slip, blocks Place bet and can be removed; the browser sends the price it shows and the BFF rejects with `MARKET_SUSPENDED` or `ODDS_CHANGED`, moving no money (autonomous decision, see D929) - `apps/web/test/slip-t68.test.tsx`, `apps/web/test/player/handlers.test.ts`, `apps/web/e2e/slip-gone-pick.spec.ts`. A pick also names the kickoff of the fixture the player saw: when the id plays another one, the slip says so and blocks Place bet, and the BFF rejects with `MARKET_SUSPENDED` (autonomous decision, see D948)
- **CA-12:** A retried bet is the same bet: the browser sends one key per attempt, the BFF derives `reserveId` from it and looks the bet up before the odds check, and a lost debit answer keeps the ticket. An empty slip polls no match; a suspended market goes to the API whatever its price (autonomous decision, see D930) - `apps/web/test/player/handlers.test.ts`, `apps/web/test/slip-t69.test.tsx`
- **CA-13:** The slip holds up to 3 selections of different matches with combined odds, payout, remove and clear, in the three languages, at 390 and 1280 px; a pick of a match already in the slip replaces it - `apps/web/test/slip-combo.test.tsx`, `apps/web/e2e/slip-combo.spec.ts`
- **CA-14:** The BFF places an accumulator at the server's prices, refuses two legs of one match and any refused leg without moving money, settles it `WON` only when every leg wins, and shows its legs in open bets, history and decision detail - `apps/web/test/player/combo.test.ts`, `apps/web/test/legs.test.tsx`, `apps/web/e2e/slip-combo.spec.ts`; the history names each leg's teams (autonomous decision, see D950)

## Threats
T-05 (operator auth), T-04 (rule tampering), XSS in decision explanations (all values rendered escaped; CSP without `unsafe-inline`).
