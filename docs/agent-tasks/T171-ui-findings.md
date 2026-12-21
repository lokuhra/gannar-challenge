# T171 (lane B): fix what the deployed UI check saw by eye

Edit files only with Edit and Write. `git merge main` first. Your T170 findings, in this order (red-first where a test can express it; the UI exception of conventions/04 applies to purely visual ones):
1. Item 6: the Live tab count must not include finished matches (FT rows listed under Live). A test with a finished match in the list.
2. Items 2 and 3 (i18n): Spanish uses one register throughout (the existing majority; check `packages/i18n` and pick the one the GANNAR copy uses, tuteo "tú"/neutral is fine if it is the majority); Portuguese says "Recusadas" or "Rejeitadas" everywhere, not both. The missing-key test must stay green.
3. Item 4: empty state text for "Rejections by reason" and any other empty table you see in the back office, in en/es/pt.
4. Item 5: in the decision explanation, a check that passed must not read like a failure ("The declared payout does not match the odds: Passed" is confusing): rewrite the check labels so "Passed" and "Failed" read naturally; "Allowed odds range" must not appear twice (merge or distinguish the two checks); odds use the locale decimal separator in es and pt if the rest of the UI does so for money.
5. Item 7: pt at 390 px, the demo banner must not wrap into cramped lines.
6. The closed total-goals selection shows "–" on the live list: show the translated label "Closed" (en/es/pt) with a title explaining it.
Do NOT touch the 217 dead letters: they come from the failover test (see docs/deployed-verification.md).
Full web check (lint, typecheck, unit tests, build, e2e against the local stack) with evidence via `node scripts/evidence.ts T171 <name> -- <command>`; verify counts are not zero. Commit and report.
