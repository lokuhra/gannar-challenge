# T118 (lane B): small web findings

Run `git merge main` first.

1. W1 and W2 of docs/security-review.md, section T116 (missing `no-store` on `/api/demo/wallet`; repeated tickets in settle). Red test first.
2. Keyboard users tab through every match card to reach the bet slip: add a skip link (or equivalent) to the slip, translated en/es/pt. Red test first.
3. docs/diagrams/01-system.md and its SVG: the jobs box does not mention the single hold expirer (D159). Fix both and check the export (`scripts/check-diagram-exports.ts`).
4. The comment at apps/web/features/sportsbook/model.ts:99-100 still says one match is in play.
5. Save runs with `node scripts/evidence.ts T118 <name> -- <command>`, commit on your branch and report. Edit files only with Edit and Write.
