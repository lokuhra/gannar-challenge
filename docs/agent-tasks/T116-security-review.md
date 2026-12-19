# T116 (lane A): security review of the public surface

Run `git merge main` first. The service is public and a reviewer will attack it.

1. Review with the `security-review` skill and conventions/05: provider API authentication, player and operator login and sessions (cookies, JWT, CSRF, brute force), BFF routes (a player acting on another wallet, server-side odds and payout), input validation and body limits, error and log leakage, response headers, Caddy exposure of `/metrics`, `/ready` and internal routes, dependency advisories (no data about us sent anywhere beyond package names).
2. Write docs/security-review.md: each finding with severity, proof and status. Fix what is real in apps/api and infra/prod (red test first); list apps/web findings for the supervisor. Never weaken money, idempotency, locking or rate rules.
3. Do not probe the public URL or the server. Lane B is running the web e2e: no benchmarks, k6 or crash tests. Save runs with `node scripts/evidence.ts T116 <name> -- <command>`, commit on your branch and report. Edit files only with Edit and Write.
