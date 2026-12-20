# T136 (lane B): bet slip with several selections (accumulator)

Run `git merge main` first. Asked by the owner. Use the skills vercel-react-best-practices, shadcn, accessibility and zustand-state-management. Spec first (specs/004, which now says singles only), then red test, then code.

1. The player can put up to 3 selections from **different matches** in the slip: combined odds, potential payout, remove one, clear; en/es/pt; 390 and 1280 px; GANNAR style. Singles keep working as today.
2. Never two selections of the same match in one bet (correlated outcomes would give the player an edge): enforced on the server, not only in the browser. Odds, payout and result are computed server-side. The bet wins only if every selection wins; a void or cancelled match is handled as spec'd. Live and pre-match legs, the price guard, the other-fixture guard (D948) and closed events (EVENT_CLOSED) apply to every leg. Check what apps/api already enforces for multiple selections and list any gap for lane A instead of editing apps/api.
3. Show the legs in open bets, history and the back office decision detail.
4. Lane A is editing wallet SQL and contracts for a new reason code: do not edit those. Run unit tests, the slip e2e and the whole web e2e at the end, root lint and the quality gates. Save runs with `node scripts/evidence.ts T136 <name> -- <command>`, commit on your branch and report. Edit files only with Edit and Write.
