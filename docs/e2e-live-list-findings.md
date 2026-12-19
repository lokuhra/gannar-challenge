# Web e2e on the live list: why 2 of 83 failed on main

> Historical record of the T67 schedule (2026-12-19, before T107). The figures below (one match in play, 30-minute kickoffs, 12 h list window) no longer hold: D161 keeps ten matches in play, with a kickoff every 3 minutes and a 72-minute list window.

Evidence: `docs/test-evidence/20261219T0324-T67-T69-merged-main-web-e2e-FAIL.txt` (2 failed, 81 passed).
Read from code only: no stack, k6 or e2e was run for this finding.

## Verdict

**Both are tests that do not fit the new live list (T67). Not a product bug in `apps/api`**, so there is no API fix.
One product choice is worth the owner's eye (section 4). The only API change is a test that pins the fact behind both failures.

## 1. What the list holds at any moment

- `generateCatalogue` (`apps/api/src/demo/match-generator.ts:549-566`) returns what is in play, full time for 2 minutes, and what kicks off within 12 h.
- Slot `n` kicks off `n x 30 min` after the anchor (`packages/contracts/src/demo-events.ts:14,20`), and a match lasts 30 min plus 2 min of full time (`packages/contracts/src/demo-clock.ts:4-15`).
- So **at any minute there is exactly 1 match in play, and 2 only during the 2-minute full-time overlap (about 7 % of the time)**. Pinned by `apps/api/test/demo/lifecycle.test.ts` ("how many matches the list has in play at once"; run saved in `docs/test-evidence/20261219T0329-T70-live-list-count-green-pass.txt`).
- The web page opens on the first section with a count above 0, and Live is always above 0 (`apps/web/features/sportsbook/match-list-page.tsx:215-218`). `sectionOf` puts live and FT matches in Live (`apps/web/features/sportsbook/model.ts:81-87`).
- Only the active tab's matches are rendered (`match-list-page.tsx:251`). So the page at load shows **one `article`** (the other ~24 upcoming ones are in the Today/Tomorrow tabs, not in the DOM).

## 2. `sportsbook.spec.ts:23-25`: `getByRole('article').nth(1)` not found

Deterministic, not flaky: the Live tab has one card, so `nth(1)` (and `nth(2)`, `nth(3)` for `es`/`pt`) exists only in the 2-minute overlap. It passed before T67 because the old catalogue had many live matches.
Test change (lane B, `apps/web/e2e/sportsbook.spec.ts`): click the Today or Tomorrow tab first (`getByRole('tab', { name: ... })`), where there are always several cards (24 kick off within 12 h, split by Bogota day), then pick `nth(1 + localeIndex)`. Also keep the rule "a settle closes the match for new bets (D134)": upcoming matches are not settled by the clock, so this holds.

## 3. `a11y.spec.ts:37`: `firstOdds()` never resolves

`tabTo` calls `target.evaluate`, which auto-waits for the locator, so the 60 s timeout means `firstOdds()` (`apps/web/e2e/support.ts:105-115`) found **no card with a button whose text matches `/\d\.\d\d$/`**. With one card in the DOM, any of these leaves none:

1. **Goal or red-card lock (8 s, `match-generator.ts:61,390-405`).** A locked `OddsButton` appends the icon and an `sr-only` "market locked" text after the price (`apps/web/features/sportsbook/odds-button.tsx:124-130`), so the text no longer ends in a number. This is the likely one that lane B saw at 10.24: a live match whose goal rate gives long prices. Goals and cards are frequent at 18 s per match minute, so a lock covers a visible share of the match.
2. **FT card alone in Live** (2 min window): `OddsColumns` shows "match finished", no buttons (`match-row.tsx:156-166`).
3. **Live pricing budget exhausted** (`match-generator.ts:166-192,323`): a live match is shown with no markets, and the row shows "markets unavailable" (`match-row.tsx:167-175`). With a budget of 6 simulations per second and one state per match minute this is rare, but a heavy e2e run with many players can reach it.
4. **A column market already decided** (live `open` map drops decided markets, `match-generator.ts:347-352`): the column shows a dash. Both columns would have to be gone, so it is unlikely.

Even when the button is found, a locked button is `disabled`, so Tab skips it: `tabTo(firstSelection)` can also run out of presses.

Test change (lane B): in `firstOdds()` the card must have an **enabled** odds button, and the regex must not depend on the end of the text: for example `page.locator('button[aria-pressed]:not([disabled])').filter({ hasText: /\d\.\d\d/ })`. For a stable test, prefer to pick an upcoming card (open the Today tab) or mock the BFF as `list-fixture.spec.ts` does (`mockMatches`); the a11y keyboard flow is about the slip, not about live pricing.

## 4. Product note (owner's choice, not a defect)

The home list opens on Live with a single match for 93 % of the time, and the upcoming matches need one more click. Options for lane B: open on the first non-empty section other than Live when Live has fewer than 3 cards, or keep as is. The API already offers what is needed, so no change there.

## Web changes needed (lane B owns `apps/web`; nothing edited here)

| File | Change |
|---|---|
| `apps/web/e2e/sportsbook.spec.ts:21-25` | open the Today (or Tomorrow) tab before taking `getByRole('article').nth(...)` |
| `apps/web/e2e/support.ts:105-115` (`firstOdds`) | enabled odds button only, and a regex that tolerates the "locked" text; prefer the upcoming tab |
| `apps/web/e2e/a11y.spec.ts:30-38` | after `Skip to matches`, same: select an upcoming card before `tabTo(firstSelection)` |
| `apps/web/features/sportsbook/match-list-page.tsx:215-218` (optional) | the default tab when Live has 1 card |
