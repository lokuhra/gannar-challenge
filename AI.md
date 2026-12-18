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

### T20 - diagram 1: components, bet journey, failures (lane B, Sonnet)
- **Asked:** Mermaid diagrams for the component view, the reserve -> debit -> settle journey with retries, out-of-order cases and the failure scenarios, derived only from specs 002, 003 and 005.
- **Kept:** 8 Mermaid blocks (components, API instance internals, bet journey, out-of-order events, instance death, Postgres restart, retry storm, crash mid-batch) plus a failure table that links each failure to the acceptance criterion that proves it.
- **Discarded:** a first run of mermaid-cli with default settings (no Chromium in the container); fixed with a puppeteer config pointing to the image's Playwright Chromium (D900).
- **Verified:** `docs/test-evidence/*-T20-diagram1-pass.txt` (8 charts rendered, no syntax errors in the SVGs); the earlier FAIL run is kept.
