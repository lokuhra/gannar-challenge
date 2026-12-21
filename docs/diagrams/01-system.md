# Diagram 1 - System: components, bet journey and failures

Sources: `specs/003-wallet-api.md` (money model, idempotency, out-of-order), `specs/005-deploy-and-ops.md` (topology, chaos plan), `specs/002-risk-model.md` (hard limits under the wallet lock), decisions D913 (player BFF), D914 and D916 (two hostnames), D917 (sportsbook pages), D924 and D925 (player login and top-up), D134 to D138 (closed events, per-player outcomes), D142 (liability shards), D144 (back-office role), D145 (risk outbox), D928 (operations view). Every arrow was checked against `infra/prod/docker-compose.yml`, `infra/prod/caddy/Caddyfile`, `apps/web` and `apps/api/src` (see the last section for what the first drawing got wrong). Rendered SVGs sit next to this file (`01-system-1.svg` ... `01-system-12.svg`, in the order of the diagrams below; regenerate with the command in `docs/test-evidence/*-T20-diagram1-*.txt`, which uses `puppeteer-config.json` to point mermaid-cli at the container's Playwright Chromium).

## 1. Components

```mermaid
flowchart LR
    subgraph Outside["Outside the LAN"]
        Player["Player browser<br/>(sportsbook front)"]
        Operator["Operator browser<br/>(back office, simulator)"]
        Provider["Betting provider<br/>(or the review traffic)"]
    end

    CF["Cloudflare<br/>TLS, two public hostnames<br/>on ONE tunnel"]

    subgraph Host["BOSGAME host: docker compose project gannar-challenge (restart policies, resource limits)"]
        subgraph EdgeNet["network edge (egress for the tunnel only)"]
            T1["cloudflared-1<br/>172.31.89.20"]
            T2["cloudflared-2<br/>172.31.89.21"]
        end

        Caddy["Caddy<br/>:80 routes by Host, deny/allow lists,<br/>health checks, retries<br/>published on 127.0.0.1 only"]
        Internal["Caddy :8081<br/>internal listener, /v1/* only,<br/>not published"]

        subgraph AppNet["network app (internal: no way out)"]
            subgraph ApiTier["api x3 (NestJS on Fastify)"]
                Api1["api-1"]
                Api2["api-2"]
                Api3["api-3"]
                Jobs["jobs on EVERY replica (no leader):<br/>hold expiry (one replica at a time, advisory lock), risk outbox sweeper,<br/>inbox expiry to dead_letters (24 h),<br/>hourly demo reset (advisory lock, one runs)"]
            end

            subgraph WebTier["web x2 (Next.js: pages, BFF, simulator, SSE)"]
                Web1["web-1<br/>player login: argon2id check via the API,<br/>cookie __Host-player_session (HS256 JWT)"]
                Web2["web-2"]
            end
        end

        subgraph DbNet["network db (internal)"]
            PG[("PostgreSQL 17<br/>single node, WAL on,<br/>synchronous_commit=on")]
            Migrate["migrate<br/>one-shot at deploy"]
            Backup["backup<br/>(volume backups) nightly pg_dump<br/>06:00 UTC, 14 days kept"]
        end
    end

    Player -->|"PLAY_HOST<br/>gannar.sealwise.org"| CF
    Provider -->|"PLAY_HOST /v1/*<br/>X-Provider-Key"| CF
    Operator -->|"BACKOFFICE_HOST<br/>gannar-backoffice.sealwise.org"| CF
    CF -->|"both hostnames -> http://proxy:80"| T1
    CF --> T2
    T1 --> Caddy
    T2 --> Caddy
    Caddy -->|"/v1/*, /health, /ready"| Api1
    Caddy --> Api2
    Caddy --> Api3
    Caddy -->|"pages and BFF"| Web1
    Caddy --> Web2
    Web1 -->|"API_BASE_URL=http://proxy:8081<br/>provider key, typed client"| Internal
    Web2 --> Internal
    Internal --> Api1
    Internal --> Api2
    Internal --> Api3
    Api1 -->|"two pools:<br/>gannar_api (money),<br/>gannar_bo (back office)"| PG
    Api2 --> PG
    Api3 --> PG
    Jobs -.->|"same two pools"| PG
    Migrate --> PG
    Backup -.-> PG
    PG -. "NOTIFY rule_set_published<br/>(replicas also poll every 5 s)" .-> Api1
    PG -.-> Api2
    PG -.-> Api3
```

**Database roles** (D124, D144): `migrate` runs as the owner (`POSTGRES_PASSWORD`). Each API opens two pools: `gannar_api` (`APP_DB_PASSWORD`) for the money path, demo and risk, and `gannar_bo` (`BACKOFFICE_DB_PASSWORD`), a member of the `gannar_backoffice` group, for the back office: it reads, publishes rules and sets overrides, and cannot write wallets, ledger, bets or operations, nor run a money function. Other secrets from `infra/prod/.env`: `PROVIDER_API_KEY`, `DEMO_RESULT_SECRET`, `DEMO_SESSION_SECRET`, `PLAYER_JWT_SECRET`.

The same Caddy answers both hostnames; what each host may reach (the app checks again in `apps/web/proxy.ts`, same list `HOST_ROUTES`, D914 and D916):

```mermaid
flowchart TB
    Req["Request reaches Caddy :80<br/>(from a cloudflared connector or the loopback port)"] --> Metrics{"path /metrics ?"}
    Metrics -->|"yes"| N404a["404 (metrics stay internal)"]
    Metrics -->|"no"| Host{"Host header"}

    Host -->|"PLAY_HOST"| PlayOp{"operator path?<br/>/backoffice*, /api/backoffice*,<br/>/api/simulation*"}
    PlayOp -->|"yes"| N404b["404"]
    PlayOp -->|"no: /v1/*, /health, /ready"| PlayApi["API pool (providers, review traffic)"]
    PlayOp -->|"no: any other path<br/>(deny-list, D916)"| PlayWeb["web pool, round robin:<br/>sportsbook pages, /bets,<br/>/responsible-gaming, /api/demo/*,<br/>/api/wallet/*, /api/locale, icons"]

    Host -->|"BACKOFFICE_HOST"| BoAllow{"allowlist"}
    BoAllow -->|"/health, /ready"| BoApi["API pool"]
    BoAllow -->|"/api/simulation*"| BoSim["web pool, sticky by cookie<br/>gannar_web (a run lives in one replica)"]
    BoAllow -->|"/, /backoffice*, /api/backoffice*,<br/>/_next/*, /api/locale, icons"| BoWeb["web pool, round robin<br/>(/ redirects to /backoffice)"]
    BoAllow -->|"anything else, including /v1/*"| N404c["404"]

    Host -->|"127.0.0.1 / localhost<br/>(deploy.sh, compose health check)"| Loop["/health and /ready only,<br/>everything else 404"]
    Host -->|"unknown Host"| N404d["404"]

    PlayWeb --> Proxy["apps/web/proxy.ts: same split again,<br/>CSP nonce, security headers,<br/>/backoffice needs the session cookie<br/>(presence only; the API authorises)"]
    BoWeb --> Proxy
    BoSim --> Proxy
```

Not drawn above: on the play host Caddy also sends `/docs` (Swagger UI) and `/openapi.yaml` to the API pool (D189), both public and reading no player or money data. Before it listens, each API replica opens its whole player pool and runs a rolled-back reserve on every connection (D185), and keeps those connections open with TCP keepalive (D187).

What lives inside one API instance and the database call it makes:

```mermaid
flowchart TB
    Req["HTTP request"] --> Parse["Fastify + zod pipe<br/>parse and validate"]
    Parse --> Guard["Guard per route, no global guard:<br/>ProviderKeyGuard (wallet, demo, player login; constant-time compare)<br/>SessionGuard (back office, by role)<br/>@Public(): login, health, ready, metrics"]
    Guard --> Pure["TypeScript pure checks<br/>payout mismatch, odds range, selection count<br/>(cached rule set)"]
    Pure --> Fn["ONE round trip: PL/pgSQL wallet_reserve / debit / settle / cancel"]

    subgraph Tx["Single transaction in PostgreSQL"]
        Closing["demo legs only: per-player advisory lock,<br/>closed_events -> EVENT_CLOSED"]
        Idem["INSERT ... ON CONFLICT<br/>idempotency key (operation, reserveId)"]
        Lock["SELECT ... FOR UPDATE<br/>wallet row"]
        Limits["Hard limits vs stored level<br/>+ event liability<br/>(K shard rows per event, see below)"]
        Write["ledger (append-only), bet,<br/>decision and risk_outbox rows"]
        Closing --> Idem --> Lock --> Limits --> Write
    end

    Fn --> Closing
    Write --> Resp["jsonb response stored with<br/>hash of canonical payload"]
    Resp --> Out["2xx only after COMMIT"]
    Out --> Metrics["/metrics stage histograms<br/>JSON decision log line"]
    Out --> Risk["after the commit: apply the risk_outbox event<br/>(delete it and update player_risk in one transaction)"]
    Sweeper["RiskOutboxJob, every replica, every 2 s<br/>picks up events older than 3 s"] --> Risk
```

**Event liability shards** (D016, D142): the seeded rule set has `eventLiabilityShards: 1` (one counter row per event). For a hot event, the owner script `apps/api/db/ops/shard-event-liability.sql` publishes the same rules with K = 8 (each shard capped at floor(cap / 8)); `deploy.sh` runs it on every deploy (idempotent; it changes nothing if a counter already holds more than its new share), so the BOSGAME deployment has K = 8. K cannot change through the rule editor, so the hourly demo reset (D126) restores the baseline limits under the active K and keeps the active event cap where lowering it is refused (D151). The deploy also publishes the live odds floor of 1.05 (`apps/api/db/ops/live-min-odds.sql`), and the reset keeps it (D182).

**Risk counters** (D145): the money transaction writes one `risk_outbox` row, so an event exists exactly when the money committed; a crash delays the update by a few seconds, never loses it. An event that fails 5 times goes to `risk_outbox_dead`.

## 2. Bet journey: reserve -> debit -> settle, with retries

Rules: `available = balance - held`; reserve moves `held`, debit moves `balance` and `held`, settle WON pays `balance += payout`. Every response is committed before it is sent.

```mermaid
sequenceDiagram
    autonumber
    participant P as Provider
    participant C as Caddy
    participant A as API instance
    participant D as PostgreSQL

    P->>C: POST /reserve (reserveId R, stake 20.00)
    C->>A: forward
    A->>D: wallet_reserve (one round trip)
    Note over D: idempotent insert, lock wallet row,<br/>hard limits + level, held += 20.00,<br/>ledger HOLD, decision row, COMMIT
    D-->>A: ACCEPTED (or REJECTED, nothing moves)
    A-->>P: 200 ACCEPTED

    Note over P,A: Retry: response lost or timeout
    P->>C: POST /reserve (same R, same payload)
    C->>A: forward (possibly another instance)
    A->>D: wallet_reserve
    Note over D: unique key hit: no money moves
    D-->>A: stored response
    A-->>P: 200 same body, idempotentReplay=true

    P->>C: POST /reserve (same R, different payload)
    C->>A: forward
    A->>D: wallet_reserve
    D-->>A: payload hash differs
    A-->>P: 409 IDEMPOTENCY_CONFLICT (nothing applied)

    P->>C: POST /debit (R)
    C->>A: forward
    A->>D: wallet_debit
    Note over D: balance -= 20.00, held -= 20.00,<br/>ledger DEBIT, state debited, COMMIT
    D-->>A: DEBITED
    A-->>P: 200 DEBITED

    P->>C: POST /settle (R, WON, payout 45.00)
    C->>A: forward
    A->>D: wallet_settle
    Note over D: balance += 45.00, ledger PAYOUT,<br/>state settled (terminal), COMMIT
    D-->>A: SETTLED
    A-->>P: 200 SETTLED

    P->>C: POST /settle (R) again
    C->>A: forward
    A->>D: wallet_settle
    D-->>A: stored response
    A-->>P: 200 idempotentReplay=true (no payout twice)
```

Hold expiry: a reserve not debited within the rule set's `holdTtlSeconds` (120 s in rule set v1) is expired by a job (one replica at a time through an advisory try-lock, D159; `FOR UPDATE SKIP LOCKED` keeps overlapping runs safe) that releases the hold (ledger `RELEASE`). A later debit gets `409 RESERVE_EXPIRED`.

### 2.1 Out of order events

```mermaid
sequenceDiagram
    autonumber
    participant P as Provider
    participant A as API instance
    participant D as PostgreSQL

    rect rgb(235, 245, 255)
    Note over P,D: Settle before debit (CA-6)
    P->>A: reserve R
    A->>D: wallet_reserve
    D-->>A: ACCEPTED, held += stake
    P->>A: settle R (WON) before any debit
    A->>D: wallet_settle
    Note over D: ONE transaction: implicit debit<br/>(balance -= stake, held -= stake)<br/>then PAYOUT, state settled
    D-->>A: SETTLED
    A-->>P: 200
    P->>A: debit R (late)
    A->>D: wallet_debit
    D-->>A: no-op replay
    A-->>P: 200 outcome ALREADY_APPLIED, no money moves
    end

    rect rgb(255, 248, 230)
    Note over P,D: Settle (or debit) before reserve (CA-7)
    P->>A: settle R (bet unknown)
    A->>D: store in inbox_events
    Note over D: durable, COMMIT first
    D-->>A: stored
    A-->>P: 202 PARKED
    P->>A: reserve R
    A->>D: wallet_reserve
    Note over D: accepted, inbox drained in the same<br/>transaction chain, applied exactly once
    D-->>A: ACCEPTED + parked event applied
    A-->>P: 200 ACCEPTED
    Note over D: events not applicable after 24 h<br/>move to dead_letters (INBOX_EXPIRED, back office)
    end

    rect rgb(255, 235, 235)
    Note over P,D: Cancel before reserve
    P->>A: cancel R (bet unknown)
    A->>D: store tombstone
    A-->>P: 202 PARKED (operation CANCEL)
    P->>A: reserve R (late)
    A->>D: wallet_reserve
    D-->>A: tombstone found
    A-->>P: REJECTED ALREADY_CANCELLED
    end
```

### 2.2 The player front: login, then the same journey through the BFF (D913, D924, D925, D134, D137)

The browser never holds the provider key and never names a player. There is no sign-up and no anonymous session: five fixed demo accounts `player1`..`player5` (public password, simulated money). Only these BFF routes exist for it:

- Session: `POST /api/player/login`, `GET /api/player/me`, `POST /api/player/logout`, `POST /api/player/logout-all`, `POST /api/player/topup`.
- Views: `GET /api/demo/match`, `GET /api/demo/matches` (public, a visitor sees a neutral "preview" timeline), `GET /api/demo/wallet`, `GET /api/demo/bets` (session).
- Money: `POST /api/wallet/bet`, `POST /api/wallet/settle` (session).

Every one first applies the per-IP limit of its web replica, and every write refuses a cross-site request (`Sec-Fetch-Site` / `Origin`).

```mermaid
sequenceDiagram
    autonumber
    participant B as Player browser
    participant W as web replica (BFF)
    participant A as API instance
    participant D as PostgreSQL

    Note over W,A: every BFF to API call goes through Caddy :8081 with the provider key
    B->>W: POST /api/player/login {username, password}
    W->>A: POST /v1/demo/players/login
    A->>D: argon2id check, shared login limiter
    A-->>W: player, token version, balance
    W-->>B: 200 + Set-Cookie __Host-player_session (HS256 JWT, 8 h, HttpOnly, Secure, SameSite=Lax)

    B->>W: POST /api/wallet/bet {matchId, stake, picks} (cookie)
    W->>A: GET /v1/demo/players/{id}/auth?jti= (token version, revoked?)
    A->>D: one indexed read (players, player_revoked_tokens)
    W->>A: GET /v1/demo/match?matchId (odds come from the server, the player's own timeline)
    Note over W: payout = bigint helper expectedPayout, no float
    W->>A: POST /v1/wallet/reserve (reserveId W-uuid)
    A->>D: wallet_reserve (section 2, a closed event is rejected EVENT_CLOSED)
    A-->>W: decision
    alt ACCEPTED
        W->>A: POST /v1/wallet/debit (same reserveId)
        A->>D: wallet_debit
        W-->>B: ACCEPTED + signed ticket (bet, stake, payout, picks)
    else REJECTED
        W-->>B: REJECTED + reason code, nothing debited
    end

    B->>W: POST /api/wallet/settle {matchId, tickets}
    Note over W: every ticket must verify, belong to this player and this match, else 403 before any money call
    loop each ticket: outcome of that bet only
        W->>A: POST /v1/demo/matches/{id}/results {playerId, reserveId}
        A-->>W: outcome of the bet's own selection (per-player timeline)
    end
    loop each ticket, in order, stop at the first failure
        W->>A: POST /v1/wallet/settle (WON = signed payout, LOST = 0.00)
        A->>D: wallet_settle, same transaction writes closed_events (player, event, instance)
        A-->>W: SETTLED or stored response (idempotent replay)
    end
    W-->>B: outcomes of own picks + settled bets + balance

    B->>W: POST /api/player/logout
    W->>A: PUT /v1/demo/players/{id}/revoked-tokens/{jti}
    W-->>B: 204 + cookie expired
```

**Demo outcomes are per player** (D137): a match timeline is drawn from `HMAC(DEMO_RESULT_SECRET, matchId, instance, playerId)`, so what one account learns says nothing about another's. **A settled demo event is closed for that player** (`closed_events`, D134, D137): `wallet_reserve` rejects a new leg on it with `EVENT_CLOSED`; a per-player advisory lock serialises the reserve with the settle (D138).

**Logout and refill:** logout revokes one token id (`player_revoked_tokens`); "log out everywhere" raises `players.token_version`. The top-up is a ledger row (`DEMO_TOPUP`, under the wallet lock, D925), so reconciliation holds. Secrets: `PLAYER_JWT_SECRET` signs the session, `DEMO_SESSION_SECRET` signs the bet tickets, both equal on the two web replicas.

The operator console uses a different BFF on the other host: `/api/backoffice/*` relays to `/v1/backoffice/*` with the operator session cookie only (never the provider key), and `/api/simulation*` runs the simulator inside the web replica that started the run (sticky route). Its live operations page reads `GET /v1/backoffice/operations`: the last 5 minutes of the decision log (rate, p50/p95/p99 per stage, rejections, slowest ten), not `/metrics` (D928).

## 3. Failure scenarios

### 3.1 Instance dies mid-request

```mermaid
sequenceDiagram
    autonumber
    participant P as Provider
    participant C as Caddy
    participant A1 as api-1
    participant A2 as api-2
    participant D as PostgreSQL

    P->>C: POST /debit (R)
    C->>A1: forward
    A1->>D: wallet_debit
    Note over A1: process killed
    alt killed before COMMIT
        D--xA1: transaction rolled back by Postgres
        Note over D: nothing happened, provider got no 2xx
    else killed after COMMIT, before response
        D-->>A1: committed
        Note over D: money moved once, response stored
    end
    C--xA1: connection error
    Note over C: health check fails once, api-1 leaves rotation
    C->>A2: retry the idempotent call
    A2->>D: wallet_debit
    Note over D: first case: applied now.<br/>second case: stored response
    D-->>A2: DEBITED (idempotentReplay=true in the second case)
    A2-->>P: 200
    Note over C: api-1 restarts, passes /ready, rejoins rotation
```

### 3.2 PostgreSQL restarts

```mermaid
stateDiagram-v2
    [*] --> Healthy
    Healthy --> DbDown: Postgres restarts or crashes
    DbDown --> Healthy: WAL replay, /ready green again

    state DbDown {
        [*] --> Rejecting
        Rejecting: /ready fails (DB unreachable)
        Rejecting: requests fail fast with 503 and Retry-After
        Rejecting: no 2xx is ever sent for uncommitted work
    }

    state Healthy {
        [*] --> Serving
        Serving: pool reconnects on its own
        Serving: provider retries land on stored responses
    }
```

### 3.3 Retry storm and overload

```mermaid
flowchart TB
    Storm["Every request sent 3x,<br/>some after the response"] --> Kind{"Which copy?"}
    Kind -->|"concurrent duplicates"| Serialise["Serialise on the unique key<br/>INSERT ... ON CONFLICT<br/>(never on app memory)"]
    Kind -->|"after the response"| Stored["Stored response returned,<br/>idempotentReplay=true"]
    Kind -->|"after a restart"| Stored
    Kind -->|"same key, other payload"| Conflict["409 IDEMPOTENCY_CONFLICT"]
    Serialise --> One["Exactly one hold / charge / payout"]
    Stored --> One
    Conflict --> One
    Storm --> Load{"Queue building up?"}
    Load -->|"pool saturated"| Shed["503 OVERLOADED + Retry-After<br/>(no unbounded queue)"]
    Shed --> Backoff["Provider backs off and retries,<br/>still idempotent"]
```

### 3.4 Crash in the middle of a result batch (20,000 settles)

```mermaid
sequenceDiagram
    autonumber
    participant L as Load / chaos runner
    participant A as api (killed with SIGKILL)
    participant D as PostgreSQL
    participant R as Reconciliation query

    L->>A: 20,000 settles in 60 s (30% before debit)
    loop each settle is its own transaction
        A->>D: wallet_settle
        D-->>A: COMMIT then response
    end
    Note over A: SIGKILL while requests are in flight
    Note over D: settles committed so far are durable,<br/>in-flight ones rolled back, none half applied
    L->>A: restart replica, resend the WHOLE batch
    loop every settle again
        A->>D: wallet_settle
        D-->>A: new work applied, already done work returns the stored response
    end
    L->>R: run reconciliation
    R-->>L: wallet.balance = opening + sum(ledger balance_delta)<br/>wallet.held = sum(ledger held_delta)<br/>zero duplicates, zero losses
```

### 3.5 Web replica or tunnel connector down

Neither one touches money: both sit in front of the API, which decides. The diagram shows what the visitor sees.

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant CF as Cloudflare
    participant T as cloudflared-1 and -2
    participant C as Caddy
    participant W as web-1 and web-2
    participant A as API replicas

    Note over T: cloudflared-1 is killed
    B->>CF: GET play host
    CF->>T: the tunnel has two connectors, the edge uses the one still connected (-2)
    T->>C: http://proxy:80
    Note over W: web-1 is killed
    C->>W: attempt on web-1 fails
    C->>W: retried on web-2 inside lb_try_duration 3 s
    W->>A: BFF call through Caddy :8081 (typed client, idempotent)
    A-->>W: stored or fresh response
    W-->>B: 200 page or JSON
    Note over C,W: web-1 is out after one failed probe (GET /, 2 s), back after 2 passes.<br/>A simulator run on web-1 is lost (sticky cookie gannar_web, D907), bets are not.
    Note over T: compose restarts the killed container (restart: unless-stopped)
```

### 3.6 Failure table

| Failure | What happens | Why money stays correct | Proof (spec 003 / 005) |
|---|---|---|---|
| One API instance dies (SIGKILL, OOM) | Caddy drops it after one failed health check and retries the call on another instance; the instance restarts and rejoins after `/ready` | Every operation is idempotent; a commit either happened (stored response) or did not (retry applies it once) | 005 CA-2 `loadtest/chaos/kill-replica.mjs` (success > 99.5%, reconciliation clean) |
| SIGTERM (deploy, restart) | In-flight requests finish before exit (`stop_grace_period`) | Graceful drain; anything cut off is retried safely | 005 CA-6 `graceful-shutdown.test.ts` |
| PostgreSQL restarts | `/ready` fails, requests get 503 + `Retry-After`, pools reconnect | `synchronous_commit=on`: a 2xx is only sent after the WAL is flushed; uncommitted work is rolled back and never confirmed | 005 CA-3 `loadtest/chaos/restart-stack.mjs` |
| Whole stack restart under load | Everything comes back through compose restart policies | No in-memory queue holds results; retries resolve to stored responses | 005 CA-3 |
| Retry storm (3x per request) | Duplicates serialise on the unique key; late copies return the stored response | Unique constraint on `(operation, reserveId)` + payload hash | 003 CA-3, CA-4, CA-5 |
| Crash mid-batch (20,000 settles) | Committed settles are durable, the rest are resent and applied once | One transaction per operation; reconciliation equals expected | 003 CA-8 `loadtest/chaos/crash-mid-batch.test.ts` |
| Same-player burst (50-200 concurrent) | Requests queue on the wallet row, limits checked under the lock | Row lock + CHECK constraints (`balance >= 0`, `held <= balance`) | 003 CA-2 |
| Overload | `503 OVERLOADED` with `Retry-After` instead of an unbounded queue | Rejected before any money moves | `loadtest/k6/reserve-1000rps.js` |
| Event arrives out of order | Parked in `inbox_events`, tombstoned or applied implicitly | Durable inbox committed before `202 PARKED`; applied exactly once on drain | 003 CA-6, CA-7 |
| One cloudflared connector dies | The other connector of the same tunnel keeps both hostnames up | Nothing touches money: the tunnel carries requests, Caddy and the API decide | 005 (T41 deploy, `*-T41-deploy-bosgame-*`) |
| One web replica dies | Caddy health probe (`/`, 2 s) drops it, the failed attempt is retried on the other replica (3 s window); a simulator run started on it is lost (sticky cookie, D907) | The BFF holds no money state: bets are idempotent API calls, tickets are signed and the browser keeps them | D907, D913 |
| Player BFF abused (forged ticket, other player, cross-site POST, flood) | `403`, `429` or a cross-site refusal before any API call | Session cookie and tickets are HMAC-signed, writes check `Sec-Fetch-Site`/`Origin`, per-IP limit; the money rules still hold in the API | D913 |
| Crash between the money commit and the risk update | The sweeper of any replica applies the `risk_outbox` row | The event was written in the money transaction and is deleted in the one that counts it (exactly once) | D145, `apps/api/test/risk/risk-outbox.test.ts` |
| Flaw in the operator API | It can only use the `gannar_backoffice` role | No write on wallets, ledger, bets or operations, no money functions | D144, `apps/api/test/db/backoffice-role.test.ts` |
| Operator route probed on the player host | Bare 404 from Caddy (and from `proxy.ts`) | Two independent layers, one list (`HOST_ROUTES`), parsed against the Caddyfile by a test | D914, D916 |
| Hold expiry job runs on three replicas at once | Every replica ticks but one at a time expires (advisory try-lock, D159); `FOR UPDATE SKIP LOCKED` still hands every expired reserve to exactly one if runs overlap | One `RELEASE` ledger row per hold; a debit that arrives later gets `409 RESERVE_EXPIRED` | 003 (hold expiry), `apps/api/src/wallet/expiry.job.ts` |
| Hourly demo reset on several replicas | A session advisory lock lets one replica reset; the others skip the run | Resets only rules and operator overrides (through the audited services, keeping K = 8 and the active event cap); balances and ledger are never touched | D126, D151, `apps/api/src/demo/demo-reset.job.ts` |
| Data is wrong or the volume is lost | Restore the latest nightly dump with `pg_restore` (14 days kept, volume `backups`); this is a restore, not a failover | Dumps are consistent snapshots; the loss window is up to 24 h on this host (RDS PITR on AWS closes it) | `docs/deploy-runbook.md`, `infra/prod/backup/backup.sh` |
| Postgres is a single node | Known single point of failure on the BOSGAME host | The AWS design (diagram 2) uses Multi-AZ RDS; documented in the README | spec 005 |

## 4. Delivery and quality gate

What stands between a commit and the running stack. Nothing deploys by itself: the supervisor runs the deploy with the owner's OK.

```mermaid
flowchart LR
    Dev["Commit on a lane branch<br/>(test evidence saved in<br/>docs/test-evidence)"] --> Push["git push"]
    Push --> Hook[".githooks/pre-push<br/>node scripts/check-quality.ts<br/>react-doctor: apps/web zero findings<br/>nestjs-doctor: apps/api >= 98, zero errors"]
    Hook -->|"fails"| Stop["push blocked"]
    Hook -->|"passes"| Remote["Remote branch"]
    Push -. "--no-verify skips the hook only" .-> Remote
    Remote --> CI[".github/workflows/code-quality.yml<br/>same script on every push and pull request"]
    CI -->|"fails"| Red["red check"]
    CI -->|"passes"| Merge["Supervisor merges to main"]
    Merge --> Deploy["scripts/deploy-bosgame.ts<br/>git archive of the commit, scp"]
    Deploy --> Sh["infra/prod/bosgame/deploy.sh<br/>docker compose -p gannar-challenge<br/>up -d --build --wait<br/>--profile tunnel when the token exists"]
    Sh --> Stack["api x3, web x2, Caddy, Postgres,<br/>backup, cloudflared x2"]
    Stack --> Smoke["scripts/smoke-public.ts,<br/>latency-public.ts: both hostnames,<br/>/metrics not public"]
```

## 5. Where the first drawing and the code disagreed (fixed above)

| Was drawn | The code says | Fixed |
|---|---|---|
| One public host; Caddy sends everything to api or web | Two hostnames on one tunnel, Caddy routes by `Host`: play host deny-list (`@operator` 404), back office host allowlist, loopback host answers `/health` and `/ready` only, unknown host 404 (`Caddyfile`, D914, D916) | Components diagram and the host routing diagram |
| `Web -> Caddy` as one arrow | The web replicas call an internal, unpublished Caddy listener `:8081` that serves only `/v1/*` and appends the replica to `X-Forwarded-For` | Components diagram |
| Caddy published as the stack's edge | `127.0.0.1:8580` only; the tunnel reaches `proxy:80` on the `edge` network; `app` and `db` networks are internal | Components diagram |
| Event liability in K=16 shards | K=1 row per event in rule set v1 (D016); K=8 only through the owner script (D142); D010's 16 was replaced | Inside-one-API diagram |
| `HOLD_TTL` (120 s) | It is `holdTtlSeconds` of the active rule set (120 in v1), read by `wallet_reserve` | Section 2 |
| Table `dead_letter` | Table `dead_letters`, reason `INBOX_EXPIRED` (also `RESERVE_REJECTED`) | Section 2.1 |
| "Guard: provider key" for every route | No global guard: `ProviderKeyGuard` (wallet, demo), `SessionGuard` (back office), explicit `@Public()` on login, health, ready, metrics (D129) | Inside-one-API diagram |
| No player BFF, no `migrate`, no `backup`, one tunnel box per connector without addresses | Section 2.2; the `migrate` one-shot and the nightly `backup` exist in the compose file; connectors have fixed addresses that Caddy trusts for `Cf-Connecting-Ip` | Components diagram, 2.2 |
| "Cloudflare: WAF off for review host" | Cannot be verified from this repository (it is a dashboard setting); removed from the drawing | Components diagram |
| Failure table without web or tunnel failures | Rows added for a cloudflared connector, a web replica, the BFF abuse cases and the operator probe | Section 3.5 and 3.6 |
