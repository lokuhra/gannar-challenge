# Security review of `main` (T40)

Date: 2026-12-19. Reviewed commit: `4c481d7`. Scope: provider API, back office authentication and roles, player BFF, player login, top-up and deploy files. Method: reading the code; the one finding fixed here was reproduced with a failing test first. Nothing was attacked on the deployed system, and no scanner other than `pnpm audit --prod` was run ("No known vulnerabilities found").

This follows the earlier reviews fixed in T40a and T40b.

## Result

No High finding. One Medium finding, fixed. The rest are Low or accepted by design.

| # | Severity | Where | Finding | Status |
|---|---|---|---|---|
| S1 | Medium | `apps/api/src/backoffice/auth/auth.service.ts:52`, `apps/api/src/demo/player-auth.service.ts:44` | Login limit bypassed by parallel requests | **Fixed** (D149) |
| S2 | Low | `apps/web/lib/bff.ts:49`, `apps/web/lib/player/handlers.ts:61` | No body size limit set by the web app | Open, lane B |
| S3 | Low | `apps/web/features/simulation/limits.ts:8` | Anyone with the public operator login can put load on the demo | Accepted by design; optional cooldown, lane B |
| S4 | Low | `apps/web/lib/player/limits.ts:12` | BFF per-IP limits are per web replica | Known limitation (README) |
| S5 | Low | `infra/prod/caddy/Caddyfile` (`handle /v1/*` of the player host) | The operator API, login included, also answers on the player host | Open, lane B |
| S6 | Low | `apps/api/src/backoffice/overview/stream.service.ts:87` | The 100 live-stream slots per replica are not capped per session, so one viewer can take them all | Open |
| S7 | Low | `apps/api/src/backoffice/auth/session.repository.ts:44` | Expired and revoked operator sessions are never deleted | Open |
| S8 | Low | `.dockerignore` | `.env` and `.env.*` match the repository root only, so `infra/prod/.env` and `infra/prod/secrets/` are sent to the build daemon. No Dockerfile copies them into an image | Open |
| S9 | Low | `infra/prod/backup/backup.sh:10` | Database dumps (with password hashes) are not encrypted and stay on the same host | Open, lane B |

## S1 - Login limit bypassed by parallel requests (fixed)

The limiter read the counters, then verified the password, and only then counted the failure. Requests sent at the same time all read "0 failures": 20 parallel wrong passwords were all verified, against a limit of 5. This allowed faster guessing than intended and let one client queue many argon2id verifications (19 MiB each).

Fix: `LoginRateLimiter.admit` counts the guess before the verification with the atomic upsert, and refuses what is above the limit from the count it gets back. A successful login clears the counter, as before. Side effect: more than 5 simultaneous logins of one account from one address are now refused with `429` even when the password is right.

Evidence: red `docs/test-evidence/20261219T0303-T40-login-burst-red-FAIL.txt`, green `docs/test-evidence/20261219T0304-T40-login-burst-pass.txt`. Test: `apps/api/test/backoffice/login-burst.test.ts`.

## Web findings for lane B (not edited here)

- **S2.** `forwardRequest` calls `request.text()` and the player handlers call `request.json()` with no size check, and the Caddy web pool sets no `request_body` limit (`conventions/05` asks for one). Next.js buffers bodies behind `proxy.ts` up to its own default (10 MB as documented; not measured here). Suggested: `request_body { max_size 64KB }` on the web routes of the Caddyfile.
- **S3.** The simulator accepts up to 200 requests per second for 120 s with 200 players and can be started again as soon as it ends. That is the feature the reviewer is asked to try; a short cooldown between runs would limit abuse.
- **S5.** Answer `404` for `/v1/backoffice/*` on the player host, keeping `/v1/wallet/*` and `/v1/demo/*`.

## Checked and found in order

- **Provider API:** every wallet and demo route sits behind `ProviderKeyGuard`; the key is compared as SHA-256 digests in constant time and an unset key denies everything; production refuses to start without one. Bodies are validated by strict schemas, the default body limit is 64 KiB, errors carry no internals and the key, cookies and `Set-Cookie` are redacted from logs.
- **Back office:** `__Host-` cookie with `HttpOnly; Secure; SameSite=Strict`, random 256-bit token stored as SHA-256, role read from the database on every request, routes without a role are refused, cross-site writes refused, open streams closed after logout or expiry, database role without money writes.
- **Client address:** Caddy overwrites `X-Forwarded-For` with the address it saw, believes `Cf-Connecting-Ip` only from the tunnel connectors, and the API trusts the header only from the internal subnet.
- **SQL:** user input is always a bound parameter; the interpolated parts are constants; the player search escapes `LIKE` wildcards.
- **Player BFF:** signed per-session JWT with pinned algorithm, issuer, audience and expiry, checked against revocation on each call; the player id comes from the session and never from the browser; payout and result are decided on the server; settle tickets are HMAC-signed and bound to the player and the match; production fails closed without the secrets.
- **Top-up:** only fixed demo accounts, decided and written under the wallet row lock in one function, idempotent by key, cooldown from the ledger.
- **Deploy:** secrets generated on the host and never in the archive (`git archive`), `.env` created with mode 0600, tunnel token 0400, containers read-only, without capabilities and not root, internal networks, the only published port bound to loopback, images pinned by digest.

## Accepted risks

- Demo passwords (operator, viewer, players) are public on purpose; rules and overrides are restored every hour (D126).
- One shared provider key, without request signing, as the specs ask for this challenge; in a real integration an HMAC signature with a timestamp and per-provider keys would replace it.
