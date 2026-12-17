# Observability (the review asks to explain a rejection and where latency goes)

- One structured log line per decision with: `requestId`, `reserveId`, `playerId`, decision, `reasonCodes[]`, signals with the values and thresholds compared, rule-set version, and per-stage timings (`parseMs`, `dbLockMs`, `riskMs`, `commitMs`, `totalMs`).
- Decisions are also persisted in a `decisions` table so the back office can explain any bet after the fact.
- Prometheus-style `/metrics`: request counters by operation and outcome, latency histograms per stage, in-flight requests, DB pool usage.
- `/health` (liveness) and `/ready` (DB reachable) endpoints; graceful shutdown on SIGTERM that finishes in-flight work.
- Rejection reason codes are an English enum documented in the spec and translated by the UI.
