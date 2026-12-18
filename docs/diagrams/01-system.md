# Diagram 1 - System: components, bet journey and failures

Sources: `specs/003-wallet-api.md` (money model, idempotency, out-of-order), `specs/005-deploy-and-ops.md` (topology, chaos plan), `specs/002-risk-model.md` (hard limits under the wallet lock), decisions D913 (player BFF), D914 and D916 (two hostnames), D917 (sportsbook pages). Every arrow was checked against `infra/prod/docker-compose.yml`, `infra/prod/caddy/Caddyfile`, `apps/web` and `apps/api/src` (see the last section for what the first drawing got wrong). Rendered SVGs sit next to this file (`01-system-1.svg` ... `01-system-11.svg`, in the order of the diagrams below; regenerate with the command in `docs/test-evidence/*-T20-diagram1-*.txt`, which uses `puppeteer-config.json` to point mermaid-cli at the container's Playwright Chromium).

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
            end

            subgraph WebTier["web x2 (Next.js: pages, BFF, simulator, SSE)"]
                Web1["web-1"]
                Web2["web-2"]
            end
        end

        subgraph DbNet["network db (internal)"]
            PG[("PostgreSQL 17<br/>single node, WAL on,<br/>synchronous_commit=on")]
            Migrate["migrate<br/>one-shot at deploy"]
            Backup["backup<br/>nightly pg_dump,<br/>14 days kept"]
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
    Api1 --> PG
    Api2 --> PG
    Api3 --> PG
    Migrate --> PG
    Backup -.-> PG
    PG -. "NOTIFY rule_set_published<br/>(replicas also poll every 5 s)" .-> Api1
    PG -.-> Api2
    PG -.-> Api3
```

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

What lives inside one API instance and the database call it makes:

```mermaid
flowchart TB
    Req["HTTP request"] --> Parse["Fastify + zod pipe<br/>parse and validate"]
    Parse --> Guard["Guard per route, no global guard:<br/>ProviderKeyGuard (wallet, demo; constant-time compare)<br/>SessionGuard (back office, by role)<br/>@Public(): login, health, ready, metrics"]
    Guard --> Pure["TypeScript pure checks<br/>payout mismatch, odds range, selection count<br/>(cached rule set)"]
    Pure --> Fn["ONE round trip: PL/pgSQL wallet_reserve / debit / settle / cancel"]

    subgraph Tx["Single transaction in PostgreSQL"]
        Idem["INSERT ... ON CONFLICT<br/>idempotency key (operation, reserveId)"]
        Lock["SELECT ... FOR UPDATE<br/>wallet row"]
        Limits["Hard limits vs stored level<br/>+ event liability (K=1 row per event by default)"]
        Write["ledger (append-only), bet,<br/>decision rows"]
        Idem --> Lock --> Limits --> Write
    end

    Fn --> Idem
    Write --> Resp["jsonb response stored with<br/>hash of canonical payload"]
    Resp --> Out["2xx only after COMMIT"]
    Out --> Metrics["/metrics stage histograms<br/>JSON decision log line"]
```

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

Hold expiry: a reserve not debited within the rule set's `holdTtlSeconds` (120 s in rule set v1) is expired by a job (`FOR UPDATE SKIP LOCKED`, safe on several instances) that releases the hold (ledger `RELEASE`). A later debit gets `409 RESERVE_EXPIRED`.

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

### 2.2 The player front: the same journey through the BFF (D913, D128)

The browser never holds the provider key and never names a player. Only these BFF routes exist for it: `POST /api/demo/session`, `GET /api/demo/match`, `GET /api/demo/wallet`, `GET /api/demo/bets`, `POST /api/demo/signout`, `POST /api/wallet/bet`, `POST /api/wallet/settle`. Every one first applies the per-IP limit (300 requests/min per web replica, 30 new demo players/hour), and every write refuses a cross-site request (`Sec-Fetch-Site` / `Origin`).

```mermaid
sequenceDiagram
    autonumber
    participant B as Player browser
    participant C as Caddy (PLAY_HOST)
    participant W as web replica (BFF)
    participant I as Caddy :8081 (internal)
    participant A as API instance
    participant D as PostgreSQL

    B->>C: POST /api/demo/session
    C->>W: web pool (round robin)
    W->>I: POST /v1/demo/players (provider key)
    I->>A: api pool
    A->>D: create demo player, 1,000.00 EUR
    A-->>W: player web-<24 hex>
    W-->>B: 200 + Set-Cookie __Host-demo_player=id.HMAC (HttpOnly, Secure, SameSite=Strict)

    B->>W: POST /api/wallet/bet {matchId, stake, picks} (cookie)
    Note over W: verify cookie HMAC, per-IP limit, cross-site check,<br/>strict schema (max 3 picks, one per market)
    W->>I: GET /v1/demo/match?matchId (odds come from the server)
    I->>A: api pool
    A-->>W: match with deterministic odds
    Note over W: payout = bigint helper expectedPayout, no float
    W->>I: POST /v1/wallet/reserve (reserveId W-uuid, provider key)
    I->>A: api pool
    A->>D: wallet_reserve (the flow of section 2)
    D-->>A: ACCEPTED or REJECTED
    A-->>W: decision
    alt ACCEPTED
        W->>I: POST /v1/wallet/debit (same reserveId)
        I->>A: api pool
        A->>D: wallet_debit
        A-->>W: DEBITED, balance
        W-->>B: ACCEPTED + signed ticket (bet, stake, payout, picks)
    else REJECTED
        W-->>B: REJECTED + reason code, nothing debited
    end

    B->>W: POST /api/wallet/settle {matchId, tickets} (up to 50)
    Note over W: every ticket must verify, belong to this player and this match, else 403 before any API call
    W->>I: POST /v1/demo/matches/{id}/results
    I->>A: api pool
    A-->>W: match results
    loop each ticket, in order, stop at the first failure
        W->>I: POST /v1/wallet/settle (WON = signed payout, LOST = 0.00)
        I->>A: api pool
        A->>D: wallet_settle
        A-->>W: SETTLED or stored response (idempotent replay)
    end
    W-->>B: results + settled bets + balance

    B->>W: POST /api/demo/signout
    W-->>B: 204 + cookie expired (next visit = a new demo player)
```

The operator console uses a different BFF on the other host: `/api/backoffice/*` relays to `/v1/backoffice/*` with the operator session cookie only (never the provider key), and `/api/simulation*` runs the simulator inside the web replica that started the run (sticky route).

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

### 3.5 Failure table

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
| Operator route probed on the player host | Bare 404 from Caddy (and from `proxy.ts`) | Two independent layers, one list (`HOST_ROUTES`), parsed against the Caddyfile by a test | D914, D916 |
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
| Event liability in K=16 shards | K=1 row per event by default (D016, `eventLiabilityShards: 1` in rule set v1); D010's 16 was replaced | Inside-one-API diagram |
| `HOLD_TTL` (120 s) | It is `holdTtlSeconds` of the active rule set (120 in v1), read by `wallet_reserve` | Section 2 |
| Table `dead_letter` | Table `dead_letters`, reason `INBOX_EXPIRED` (also `RESERVE_REJECTED`) | Section 2.1 |
| "Guard: provider key" for every route | No global guard: `ProviderKeyGuard` (wallet, demo), `SessionGuard` (back office), explicit `@Public()` on login, health, ready, metrics (D129) | Inside-one-API diagram |
| No player BFF, no `migrate`, no `backup`, one tunnel box per connector without addresses | Section 2.2; the `migrate` one-shot and the nightly `backup` exist in the compose file; connectors have fixed addresses that Caddy trusts for `Cf-Connecting-Ip` | Components diagram, 2.2 |
| "Cloudflare: WAF off for review host" | Cannot be verified from this repository (it is a dashboard setting); removed from the drawing | Components diagram |
| Failure table without web or tunnel failures | Rows added for a cloudflared connector, a web replica, the BFF abuse cases and the operator probe | Section 3.5 |
