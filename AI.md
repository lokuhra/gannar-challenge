# AI usage

Required deliverable (CA-15). Appended after every task: tools used, prompts that worked, answers discarded, and how each thing was verified.

## Tools
- Claude Code (Opus for planning/review, Sonnet for implementation loops) with the Ralph loop plugin.
- Skills: see `skills-lock.json` and the table in `CLAUDE.md`.

## Log
<!-- one entry per task: Txx - what was asked - what was kept - what was discarded and why - how it was verified (evidence file) -->

### T00 - specs, contract and plan (supervisor, Opus)
- **Asked:** turn the brief into specs, a frozen OpenAPI contract and a two-lane plan; pull GANNAR's visual identity.
- **Kept:** risk model with hard limits enforced under the wallet lock plus a behavioural score mapped to levels; PL/pgSQL hot path; implicit debit for settle-before-debit; sharded event liability.
- **Discarded:** Redis locks and in-memory queues for money (second source of truth, lost on crash); parking early settles until the debit arrives (bets could hang forever); a first token extraction by fetching the site's text only (no CSS in it) replaced by the CSS sheets and the owner's scraping.
- **Verified:** contract linted with Redocly (`docs/test-evidence/*-T00-openapi-lint-pass.txt`; the earlier FAIL runs are kept); scraped SVGs and CSS checked for scripts before use.
