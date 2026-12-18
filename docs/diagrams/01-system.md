# Diagram 1 - System: components, bet journey and failures

Sources: `specs/003-wallet-api.md` (money model, idempotency, out-of-order), `specs/005-deploy-and-ops.md` (topology, chaos plan), `specs/002-risk-model.md` (hard limits under the wallet lock). Rendered SVGs sit next to this file (`01-system-1.svg` ... `01-system-8.svg`, in the order of the diagrams below; regenerate with the command in `docs/test-evidence/*-T20-diagram1-*.txt`, which uses `puppeteer-config.json` to point mermaid-cli at the container's Playwright Chromium).

## 1. Components

```mermaid
flowchart LR
    subgraph Outside["Outside the LAN"]
        Provider["Betting provider<br/>(or simulator)"]
        Operator["Operator browser<br/>(back office)"]
        Player["Player browser<br/>(front)"]
    end

    CF["Cloudflare<br/>TLS, WAF off for review host"]

    subgraph Host["BOSGAME host (docker compose, restart policies, resource limits)"]
        T1["cloudflared 1"]
        T2["cloudflared 2"]
        Caddy["Caddy<br/>load balancer, health checks,<br/>retry on idempotent calls"]

        subgraph ApiTier["api x3 (NestJS on Fastify)"]
            Api1["api-1"]
            Api2["api-2"]
            Api3["api-3"]
        end

        subgraph WebTier["web x2 (Next.js, BFF, SSE)"]
            Web1["web-1"]
            Web2["web-2"]
        end

        PG[("PostgreSQL 17<br/>single node, WAL on,<br/>synchronous_commit=on, backups")]
    end

    Provider -->|"X-Provider-Key<br/>reserve / debit / settle / cancel"| CF
    Operator --> CF
    Player --> CF
    CF --> T1
    CF --> T2
    T1 --> Caddy
    T2 --> Caddy
    Caddy --> Api1
    Caddy --> Api2
    Caddy --> Api3
    Caddy --> Web1
    Caddy --> Web2
    Web1 -->|"typed client"| Caddy
    Web2 -->|"typed client"| Caddy
    Api1 --> PG
    Api2 --> PG
    Api3 --> PG
    PG -. "LISTEN/NOTIFY rule set changes" .-> Api1
    PG -. "LISTEN/NOTIFY" .-> Api2
    PG -. "LISTEN/NOTIFY" .-> Api3
```

What lives inside one API instance and the database call it makes:

```mermaid
flowchart TB
    Req["HTTP request"] --> Parse["Fastify + zod pipe<br/>parse and validate"]
    Parse --> Guard["Guard: provider key<br/>(constant-time compare)"]
    Guard --> Pure["TypeScript pure checks<br/>payout mismatch, odds range, selection count<br/>(cached rule set)"]
    Pure --> Fn["ONE round trip: PL/pgSQL wallet_reserve / debit / settle / cancel"]

    subgraph Tx["Single transaction in PostgreSQL"]
        Idem["INSERT ... ON CONFLICT<br/>idempotency key (operation, reserveId)"]
        Lock["SELECT ... FOR UPDATE<br/>wallet row"]
        Limits["Hard limits vs stored level<br/>+ event liability shards (K=16)"]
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

Hold expiry: a reserve not debited within `HOLD_TTL` (120 s) is expired by a job (`FOR UPDATE SKIP LOCKED`, safe on several instances) that releases the hold (ledger `RELEASE`). A later debit gets `409 RESERVE_EXPIRED`.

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
    Note over D: events not applicable after 24 h<br/>move to dead_letter (back office)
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
| Postgres is a single node | Known single point of failure on the BOSGAME host | The AWS design (diagram 2) uses Multi-AZ RDS; documented in the README | spec 005 |
