# Independent review of T67 (live matches), record

The review was done by a read-only subagent with no access to the author's reasoning. Its full text was not saved
as a file; this is the record of its findings and of what was done about each.

First review of commit 1c55f76: **NO-GO**.

- **H1 (high):** a bet open at deploy time with an `LM-` leg could be re-decided on another fixture instance. Fixed in
  a9ea96d: migration `prefixture_bets` marks those bets, they are decided on the frozen 90-minute instance (D146).
- **M1 (medium):** the market suspension after a goal was only checked on the API clock. Fixed: SQL refuses a stale
  live price (`ODDS_CHANGED`, older than 5 s or a different match minute).
- **L1 (low):** the sweep test had been lost. Restored.

Re-review: **GO**. New findings N1 (deploy must stop the old API replicas before migrating; implemented in
`infra/prod/bosgame/deploy.sh`, with an ERR trap that restarts them if the deploy fails) and N2/N3 (low).
