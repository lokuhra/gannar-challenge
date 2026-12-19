# Security review of `main` (T40)

Date: 2026-12-19. Reviewed commit: `4c481d7`. Scope: provider API, back office authentication and roles, player BFF, player login, top-up and deploy files. Method: reading the code; the one finding fixed here was reproduced with a failing test first. Nothing was attacked on the deployed system, and no scanner other than `pnpm audit --prod` was run ("No known vulnerabilities found").

This follows the earlier reviews fixed in T40a and T40b.

## Result

No High finding. One Medium finding, fixed. The rest are Low or accepted by design.

| # | Severity | Where | Finding | Status |
|---|---|---|---|---|
| S1 | Medium | `apps/api/src/backoffice/auth/auth.service.ts:52`, `apps/api/src/demo/player-auth.service.ts:44` | Login limit bypassed by parallel requests | **Fixed** (D149) |
| S2 | Low | `apps/web/lib/bff.ts:49`, `apps/web/lib/player/handlers.ts:61` | No body size limit set by the web app | Fixed afterwards (D931) |
| S3 | Low | `apps/web/features/simulation/limits.ts:8` | Anyone with the public operator login can put load on the demo | Closed: a 30 s cooldown follows each run (see T116 below); the load feature stays, by design (D156) |
| S4 | Low | `apps/web/lib/player/limits.ts:12` | BFF per-IP limits are per web replica | Accepted, known limitation (README, D156) |
| S5 | Low | `infra/prod/caddy/Caddyfile` (`handle /v1/*` of the player host) | The operator API, login included, also answers on the player host | Fixed afterwards (D933) |
| S6 | Low | `apps/api/src/backoffice/overview/stream.service.ts:87` | The 100 live-stream slots per replica are not capped per session, so one viewer can take them all | **Fixed** (D156): 5 per session |
| S7 | Low | `apps/api/src/backoffice/auth/session.repository.ts:44` | Expired and revoked operator sessions are never deleted | Fixed in T87 (D157): the hourly job purges them |
| S8 | Low | `.dockerignore` | `.env` and `.env.*` match the repository root only, so `infra/prod/.env` and `infra/prod/secrets/` are sent to the build daemon. No Dockerfile copies them into an image | **Fixed** (D156) |
| S9 | Low | `infra/prod/backup/backup.sh:10` | Database dumps (with password hashes) are not encrypted and stay on the same host | Partly fixed (D932): private files; still unencrypted |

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

## Final pass (2026-12-19, T84)

Scope: `83900ef..main`, checked against this review, `docs/threat-model.md` (T-10..T-14) and `conventions/05-security.md`. The claim that the deployed code (85a87d3) is followed only by tooling holds: `git diff --stat 85a87d3..main -- apps/api apps/web/lib packages` lists one file, a test (`apps/api/test/risk/profile-hit-table.test.ts`). Nothing was run against a container or the public URL.

| # | Severity | Where | Finding | Status |
|---|---|---|---|---|
| F1 | Low | `prueba-tecnica-senior-fullstack-developer-gannar-req-2026-0010.pdf` (tracked since 5b2f997) | The challenge brief is in git history. It holds no secret, but it is the client's document | Open owner decision (F4 of the earlier review): keep, or `git rm` and ignore it before the repository is shared |
| F2 | Info | `docs/test-evidence/20261219T0215-T69-web-red-FAIL.txt` | The failing run prints three settle tickets (base64 JSON with a signature) minted by the test stack with a test secret; no production material | Accepted |
| F3 | Info | `apps/api/src/wallet/operations.repository.ts` (`keepRefusedResult`) | Refused settle results are written to `dead_letters`, once per key (`dead_letters_once`); only a caller with the provider key reaches it | Accepted; the provider key is the trust boundary |

No High or Medium finding, so no code changed and no test was added.

**Checks and results**

- **Secrets in tracked files:** grepped `PLAYER_JWT_SECRET`, `PROVIDER_KEY`, `TUNNEL_TOKEN`, `*_SECRET`, `*PASSWORD*` assignments, JWT shaped strings, private key headers and cloud or git tokens. Hits are only test constants (`test-provider-key-...`, `e2e-provider-key-...`), `dev-only-...-never-in-production` fallbacks that production refuses, the local stack compose defaults (`*-dev-0001`) and the public demo passwords. No tunnel token or production value is tracked (`deploy.sh` reads it from `infra/prod/secrets/tunnel_token`, which `.gitignore` excludes).
- **`.env` files:** tracked are `.env.example`, `infra/prod/.env.example` and `infra/dev/stack-operators.env` (argon2id hashes of the public demo passwords, as its header says). No real `.env` and nothing under `secrets/`.
- **Evidence files:** grepped `docs/test-evidence` for `Authorization:`, `PROVIDER_KEY=` and `secret`: only test names, cost tables and the ticket of F2. No header, key or cookie value.
- **Dependency audit:** `scripts\pnpm.cmd audit --prod` returned "No known vulnerabilities found" (no high to decide).
- **Login, session, revocation:** `LoginRateLimiter.admit` (S1 fix) counts before verifying, with the atomic `RETURNING count`, on both the operator and the player login; unknown users verify against a decoy hash. The operator session and the `__Host-` cookie are unchanged since the earlier review. The new `GET /v1/backoffice/operations` sits behind `SessionGuard` + `AnyRole` and is read only. The player logout revokes only its own token id; the settle path requires a ticket signed by us, of the session's player and match.
- **Earlier findings now closed in code:** S2 (64 KiB in `apps/web/lib/request-body.ts` and in the Caddy web pool and simulation routes), S5 (`/v1/backoffice*` answers 404 on the player host) and S9 (`umask 077` in `backup.sh`; the dumps stay unencrypted on the host, D932). The deploy script now stops the old API replicas before the migration and restarts them if it fails.
- **Still open from the earlier review:** S3, S4 (known limits), S6, S7 and S8 (Low, unchanged). Closed afterwards in T85, see below.

## T85 - Lows S3, S4, S6, S7, S8

| # | Decision | Detail |
|---|---|---|
| S3 | Accepted | The load feature is what the reviewer is asked to try; it is already capped (200 req/s, 120 s, 200 players). A cooldown is in `apps/web` (lane B), so it stays a proposal |
| S4 | Accepted | Per-replica BFF limits are documented in the README; the API limits that guard money are in the database and shared |
| S6 | Fixed | `MAX_STREAMS_PER_SESSION = 5`; the opener answers `503 OVERLOADED` above it. Red `docs/test-evidence/20261219T0613-T85-stream-per-session-red-FAIL.txt` |
| S7 | Fixed (T87, D157) | The hourly demo job deletes sessions and revoked tokens expired for over a day. Not in `createSession` or any request path; a revoked, unexpired token stays revoked |
| S8 | Fixed | `.dockerignore` now has `**/.env`, `**/.env.*` (except `.env.example`) and `**/secrets`. Red `docs/test-evidence/20261219T0614-T85-dockerignore-red-FAIL.txt` |

## T116 - the public surface again (2026-12-19)

Scope: the code on `main` at T115, with the changes since `83900ef` (T85-T113). Method: the `security-review` skill and `conventions/05`, by reading the code; the two findings fixed here were reproduced with failing tests first. Nothing was sent to the public URL or the server. `pnpm audit` (all dependencies and `--prod`): "No known vulnerabilities found" (`*-T116-audit-all-pass.txt`, `*-T116-audit-prod-pass.txt`).

No High or Medium finding.

| # | Severity | Where | Finding and proof | Status |
|---|---|---|---|---|
| P1 | Low | `apps/api/src/http/zod-validation.pipe.ts` | A string with a NUL character (or a lone surrogate) passed the schemas and failed in PostgreSQL: the operator login, **without a session**, answered `500 INTERNAL` and logged an error; so did the player login and reserve. No internals in the body, nothing written | **Fixed** (D164): `400 VALIDATION_FAILED` naming the field |
| P2 | Low | `apps/api/src/health/health.controller.ts` | `/ready` is public on both hosts, is never shed and took one pool client per request, so a flood of it queued in front of the bets and could push the queue over the shedding threshold. Proof: 20 requests together ran 20 probes | **Fixed** (D164): one probe at a time per replica |
| W1 | Low | `apps/web/lib/player/handlers.ts` (`handleWallet`, `handleLogin` errors) | `/api/demo/wallet` answers a player's balance without `cache-control: no-store`, unlike `me` and `bets`. Not cached by the edge as configured (no static extension) | Closed (T118) |
| W2 | Low | `apps/web/lib/player/handlers.ts` (`handleSettle`) | One request may carry 50 tickets, repeats included, and asks the API for their results in parallel. Bounded by the body limit and the per-address rate limit; a repeated settle only replays | Closed (T118): repeated tickets dropped by reserveId |
| I1 | Info | `infra/prod/caddy/Caddyfile` (`respond @private 404`) | By Caddy's directive order the `handle` blocks run first, so this line does not decide `/metrics`. It is still not reachable: only `/v1/*`, `/health` and `/ready` are proxied to the API | Not changed |
| I2 | Info | `apps/api/src/create-app.ts` (`ROUTE_BODY_LIMITS`) | `POST /v1/demo/players` accepts 1 MiB and Fastify parses it before the guard refuses a request without the key | Accepted (D910) |

S3 of the first review is now closed in code too: a run of the simulator is followed by a 30 s cooldown (`features/simulation/manager.ts`).

**Checked and found in order:** every API route has the provider key guard or the session guard with a role (the public ones are login, `/health`, `/ready`, `/metrics`); `/v1/backoffice*` answers 404 on the player host; the player id, odds, payout and result are decided on the server; the simulator needs a session and the operator role to start or stop a run; login limits count before verifying and use the address Caddy wrote; web pages send a nonce CSP, `X-Frame-Options`, `nosniff` and HSTS; 500 answers carry no internals and logs redact the key and the cookies.
