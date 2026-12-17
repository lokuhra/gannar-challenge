# Security

- No secrets in the repo, logs, errors or the front. `.env.example` only; real values from environment/secret store.
- Every external input is validated with a schema (zod / JSON Schema) at the edge; unknown fields rejected.
- SQL only with bound parameters. No string-built SQL.
- The back office is authenticated (operator login, `HttpOnly; Secure; SameSite` cookie); the provider API uses a shared API key or HMAC signature, compared in constant time. Authorization is decided on the server, deny by default.
- Every rule change is written to an append-only audit table (who, when, old value, new value, reason).
- Logs are structured JSON with a correlation id per request; they never contain secrets or full payment-like data.
- Rate limiting and body size limits on public endpoints; security headers (CSP without `unsafe-inline` scripts) on the web app.
- Dependencies: justify each addition in the task report; `pnpm audit` clean; pin container images by digest.
