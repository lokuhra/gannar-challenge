# Diagram 2 - AWS production architecture

Sources: `specs/001-challenge-requirements.md` (CA-12: AWS architecture with justified services), `specs/003-wallet-api.md` (money model, idempotency, out of order, durability, hot path), `specs/005-deploy-and-ops.md` (the BOSGAME topology this design replaces, and its single-Postgres weakness), decisions D007, D008, D010, D142, D144, D145, D924, and the two-hostname split of the deployed stack (D914, D916; `infra/prod/caddy/Caddyfile`, `apps/web/lib/host-routing.ts`). Monthly cost: `docs/aws-cost.md`.

Files next to this one:

| File | What it is |
|---|---|
| `02-aws-production.drawio` | Editable draw.io diagram with the official AWS4 icons, numbered steps and a legend (open it in draw.io desktop or app.diagrams.net). |
| `02-aws-production.mmd` | Mermaid version of the same architecture (the block below is a copy of it). |
| `02-aws-production.svg`, `02-aws-production.png` | Exports, rendered from the Mermaid version because the draw.io CLI is not installed on the host nor in the dev container (D901, probe saved in `docs/test-evidence/*-T29-drawio-cli-probe-*.txt`). |
| `02-aws-cost.ts` | Recomputes `docs/aws-cost.md` from the public AWS price list. |

Regenerate the exports (same mermaid-cli setup as diagram 1, D900):

```
scripts\pnpm.cmd dlx @mermaid-js/mermaid-cli -p docs/diagrams/puppeteer-config.json -i docs/diagrams/02-aws-production.mmd -o docs/diagrams/02-aws-production.svg
scripts\pnpm.cmd dlx @mermaid-js/mermaid-cli -p docs/diagrams/puppeteer-config.json -i docs/diagrams/02-aws-production.mmd -o docs/diagrams/02-aws-production.png -s 2 -b white
```

With draw.io desktop installed, the AWS-icon version exports with `drawio -x -f png -e -b 10 -o docs/diagrams/02-aws-production.drawio.png docs/diagrams/02-aws-production.drawio` (not done here, D901).

![AWS production architecture](02-aws-production.svg)

```mermaid
flowchart LR
    subgraph Outside["Outside AWS"]
        Players["Players<br/>(sportsbook front)"]
        Operators["Operators<br/>(back office)"]
        Provider["Betting provider<br/>(server to server)"]
    end

    subgraph Edge["AWS global edge"]
        R53["Route 53<br/>alias records: play, backoffice, api"]
        CFP["CloudFront: play host<br/>player front"]
        CFB["CloudFront: back office host"]
        WAFP["WAF web ACL (play)<br/>managed rules, rate limit"]
        WAFB["WAF web ACL (back office)<br/>IP allowlist, managed rules, rate limit"]
        Cognito["Cognito user pool, SSO<br/>(optional, ALB authenticate-cognito)"]
    end

    subgraph Region["AWS Region: us-east-1 or sa-east-1"]
        subgraph VPC["VPC, 3 Availability Zones, no NAT gateway"]
            subgraph Public["Public subnets x3"]
                WAFR["WAF web ACL (regional)<br/>provider IP allowlist, rate rule"]
                ALB["Application Load Balancer<br/>host-based rules, cross-zone, health checks"]
            end
            subgraph App["Private app subnets x3"]
                Web["ECS Fargate: web<br/>Next.js pages + player BFF (argon2id login via API,<br/>__Host-player_session JWT) and operator BFF,<br/>2-4 tasks (2 always, as the two replicas of the demo)"]
                Api["ECS Fargate: API<br/>NestJS, 3-6 tasks, autoscaling<br/>two pools: money and back office,<br/>jobs in every task: hold expiry (SKIP LOCKED),<br/>inbox expiry, risk outbox sweeper<br/>cost: $97/month (us-east-1)"]
                Migrate["ECS one-off task: migrate<br/>owner role, run by the deploy pipeline<br/>before the new API tasks start"]
                VPCE["VPC endpoints<br/>ecr, logs, secrets, xray, S3 gateway"]
            end
            subgraph Data["Private data subnets x3"]
                Proxy["RDS Proxy<br/>pooled connections"]
                RDS[("RDS PostgreSQL primary, AZ a<br/>db.r7g.xlarge<br/>wallet row lock, append-only ledger,<br/>unique operation keys,<br/>event liability 1 row per event (K = 1,<br/>K = 8 by owner script)")]
                Standby[("RDS standby, AZ b<br/>synchronous replica,<br/>automatic failover")]
                Backups[("RDS automated backups<br/>daily snapshot + 7-day PITR<br/>(replaces the nightly pg_dump)")]
            end
        end
        ECR["ECR<br/>api + web images"]
        SM["Secrets Manager<br/>DB creds (owner, app, back office),<br/>provider key, demo, ticket<br/>and player JWT secrets"]
        subgraph Aux["Auxiliary"]
            CW["CloudWatch<br/>JSON decision logs, EMF metrics, alarms<br/>with X-Ray: $180/month (us-east-1)"]
            XR["X-Ray<br/>1% sampled traces"]
        end
    end

    Players -->|"1a HTTPS, play host"| CFP
    Operators -->|"1b HTTPS, back office host"| CFB
    WAFP -.-|"attached"| CFP
    WAFB -.-|"attached"| CFB
    R53 -.-|"play alias"| CFP
    R53 -.-|"backoffice alias"| CFB
    R53 -.-|"api alias"| ALB
    CFP -->|"2 origin: secret header,<br/>CloudFront prefix list"| ALB
    CFB -->|"2 same origin rules"| ALB
    Cognito -.-|"optional login in front of<br/>the back office rule"| ALB
    Provider -->|"3 api.* HTTPS,<br/>X-Provider-Key"| WAFR
    WAFR --> ALB
    ALB -->|"4 play host (deny-list: no operator paths)<br/>back office host (allowlist)"| Web
    ALB -->|"5 api host: /v1/*"| Api
    Web -->|"6 BFF typed client<br/>(Service Connect)"| Api
    Api -->|"7 one PL/pgSQL call per operation"| Proxy
    Proxy --> RDS
    RDS ==>|"8 sync replication"| Standby
    RDS -.->|"continuous WAL + daily snapshot"| Backups
    Migrate -->|"owner role, schema changes"| RDS
    Total["Monthly cost, On-Demand (docs/aws-cost.md):<br/>us-east-1 $1,742.50 | sa-east-1 $2,728.94 (+57%)"]
    Failures["Failure paths: API or web task dies, ALB drops it after failed checks and ECS replaces it (retries are idempotent).<br/>RDS primary fails, RDS Proxy holds clients while the standby is promoted, in-flight transactions abort, provider retries.<br/>AZ lost, 2 other AZs keep tasks and the standby becomes primary. No tunnel on AWS: CloudFront and ALB are multi-AZ managed."]
    Api --> VPCE
    Web --> VPCE
    VPCE -->|"9 image pull"| ECR
    VPCE -->|"secrets at task start"| SM
    VPCE -.->|"logs, metrics, traces"| CW
    VPCE -.-> XR
```

## Request path

1. **Two public hostnames, as in the BOSGAME deploy.** Players reach the **play host** and operators the **back office host**, each through its own **CloudFront** distribution with its own **WAF** web ACL (AWS managed rule groups, rate-based rule; the back office ACL adds an operator IP allowlist). Static assets are cached at the edge. Optionally an **Amazon Cognito** user pool (SSO) authenticates operators at the ALB before the back office rule; the app keeps its own operator login and role checks either way.
2. Both distributions forward dynamic requests to the one **ALB**, which routes **by Host** with the same lists as Caddy (`HOST_ROUTES`): the play host is a deny-list (a fixed 404 for `/backoffice*`, `/api/backoffice*`, `/api/simulation*`, everything else to web), the back office host an allowlist (`/`, `/backoffice*`, `/api/backoffice*`, `/_next/*`, locale and icons), anything else a fixed 404, and `/metrics` is never routed. `apps/web/proxy.ts` repeats the split inside the task. The ALB security group accepts only the CloudFront origin-facing prefix list, and a listener rule requires a secret origin header (rotated in Secrets Manager), so nobody bypasses the WAF.
3. The **betting provider** calls `api.<domain>` (a third Route 53 alias) **directly on the ALB**, with a regional WAF web ACL: provider IP allowlist, rate rule, managed rules. The app still checks `X-Provider-Key` (constant-time compare, spec 003).
4. The ALB routes the two browser hosts to the **web** service (Next.js on Fargate, 2-4 tasks): sportsbook pages and the player BFF (demo-account login with a player JWT, `bet`, `settle`, signed bet tickets; D913, D924) on the play host, the operator BFF on the back office host.
5. The ALB routes `/v1/*` of the `api.*` host to the **API** service (NestJS on Fastify, Fargate, 3-6 tasks across 3 AZs, target-tracking autoscaling on CPU and requests per target).
6. The web tier's BFFs call the API with the typed client over ECS Service Connect (the role of Caddy's internal `:8081` listener in the compose stack); it never talks to the database.
7. Each provider operation is **one PL/pgSQL call** (D007) through **RDS Proxy** to the primary: `INSERT ... ON CONFLICT` on `(operation, reserveId)`, `SELECT ... FOR UPDATE` on the wallet row, hard limits, event liability (**one row per event by default, K = 1; sharded only if measured contention requires it**), append-only ledger, decision row, risk outbox row (D145), stored response. The back office uses a second, least-privilege database role that cannot move money (D144). 2xx only after `COMMIT`.
8. **RDS Multi-AZ** replicates synchronously to a standby in another AZ; a committed transaction is on two AZs before the client sees 2xx. Failover is automatic.
9. Tasks have no internet egress: ECR image pulls, Secrets Manager reads, CloudWatch Logs and X-Ray go through **VPC interface endpoints** (S3 layers through the free gateway endpoint).

## Cost of the API replicas and of logs and metrics

On-Demand, per month, summed from the rows of `docs/aws-cost.md` (total: about $1,743 us-east-1, $2,729 sa-east-1). The API runs 3 tasks always, the same count as the compose stack, and 6 at peak.

| Part | us-east-1 | sa-east-1 |
|---|---|---|
| API tasks (Fargate vCPU and memory, 3-6 tasks) | $97 | $167 |
| Logs, metrics, alarms and traces (CloudWatch, X-Ray) | $180 | $289 |

A fourth always-on API task, if the one-replica-down target (T58, D147) ever asks for it, adds about a quarter to the API cost and no change to the diagram beyond the count.

## Services: why each one, and the alternative discarded

| Service | Why it is here | Alternative discarded, and why |
|---|---|---|
| **Route 53** | Three alias records: play host and back office host (their CloudFront distributions) and `api` (ALB); alias queries are free; health checks available for a later second region. | External DNS (Cloudflare, as in the BOSGAME deploy): works, but splits ownership and loses alias records to AWS targets. |
| **CloudFront** (two distributions) | One per public hostname, so each has its own WAF ACL, cache behaviour and access policy; no extra distribution fee. TLS at the edge, caching of the Next.js static assets, global WAF attachment point, shields the ALB from direct browser traffic. | Browsers straight to the ALB: no caching, larger attack surface. Putting the provider API behind CloudFront too: POSTs are never cached, each request adds a CDN hop (latency against the p99 budget) and a per-request fee (about $440/month in us-east-1 and $970 in sa-east-1 at this load, see `docs/aws-cost.md`). |
| **AWS WAF** | Three web ACLs: CloudFront play host (managed rules, rate limit), CloudFront back office host (operator IP allowlist, managed rules, rate limit) and regional on the ALB (provider IP allowlist, rate rule). Cuts abusive traffic before it costs CPU or DB locks. | Shield Advanced ($3,000/month subscription): not justified for a challenge-size service. Only security groups: no L7 rate limiting or managed rules. |
| **Application Load Balancer** | L7 routing by host and path (play host, back office host, `api.*`), health checks that drop a dead task in seconds (spec 005 CA-2), cross-zone balancing, native ECS integration. | NLB: no path routing or HTTP health semantics. API Gateway: per-request pricing ($1+/million) and an extra hop for a service that is already a long-lived HTTP server; its 29 s timeout and throttling would also need tuning. |
| **ECS on Fargate** (API and web) | Same containers as the docker compose deploy, no hosts to patch, tasks spread over 3 AZs, service autoscaling. Graviton (ARM64) tasks are ~20% cheaper. | EKS: control plane fee (~$73/month) and much more to operate for two services. EC2 Auto Scaling groups: cheaper at steady load but we patch and right-size hosts. Lambda: cold starts and per-invocation DB connections hurt the p99 < 300 ms target and connection count at 1,000 req/s. |
| **RDS for PostgreSQL Multi-AZ** (db.r7g.xlarge) | Money correctness is the database's job (row lock, ledger, unique keys, CHECK constraints, D007); Multi-AZ adds synchronous durability across AZs and automatic failover, removing the single-node weakness of the BOSGAME deploy (spec 005). | Aurora PostgreSQL: faster failover and storage auto-growth, but higher instance price and I/O charges; a valid upgrade if failover time matters more than cost. Multi-AZ DB cluster (two readable standbys): faster failover, ~50% more instance and storage cost, and we do not need read replicas. DynamoDB: no multi-row transactions with the same semantics without redesigning the ledger. |
| **RDS Proxy** | Pools connections so autoscaling tasks do not exhaust `max_connections`; holds client connections during a Multi-AZ failover and reconnects to the new primary, shortening the outage. Our calls are single statements with no session state, so connections are not pinned. | pgBouncer sidecar or service: we would operate and make it highly available ourselves. No pooler: each task holds its own pool, fine at 6 tasks but failover is slower and scale-out bursts open many connections. |
| **ECR** | Private image registry in the region, image scanning, pulled through VPC endpoints. | Docker Hub / GHCR: pulls cross the internet and need a NAT gateway and credentials. |
| **Secrets Manager** | DB credentials (rotation) for the owner (`migrate`), `APP_DB_PASSWORD` and `BACKOFFICE_DB_PASSWORD`, `PROVIDER_API_KEY`, `DEMO_RESULT_SECRET` (per-player outcomes, D137), `DEMO_SESSION_SECRET` (bet tickets, D913), `PLAYER_JWT_SECRET` (player sessions, D924), CloudFront origin secret; injected into tasks at start. | SSM Parameter Store SecureString: cheaper but no managed rotation for RDS; env files baked into images: not acceptable (conventions/05). |
| **VPC interface endpoints** (instead of a NAT gateway) | Tasks need only AWS APIs; endpoints keep traffic private and there is no general internet egress path to abuse. Similar cost to NAT at this volume (NAT: $0.045/h + $0.045/GB in us-east-1, $0.093/h + $0.093/GB in sa-east-1, per AZ). | NAT gateway per AZ: same order of cost, but opens egress to the whole internet. |
| **CloudWatch** (auxiliary) | JSON decision logs (reason codes, rule-set version, per-stage timings, conventions/06), EMF metrics for the stage histograms and pool gauges, alarms on p99, 5xx, failover and replica lag. | Self-hosted Prometheus/Grafana/Loki: more to run; Amazon Managed Prometheus is an option if the `/metrics` endpoint must be kept as is. |
| **X-Ray** (auxiliary) | Sampled distributed traces (1%) to see where time goes between ALB, task and database. | 100% tracing: cost grows linearly with requests for little extra insight; logs already carry per-stage timings for every decision. |
| **Amazon Cognito** (optional) | SSO for operators in front of the back office host (ALB `authenticate-cognito`), instead of relying only on the app login. Not in the cost total: at 5 operators it sits inside the free tier. | Keeping only the app's own operator login (what the BOSGAME deploy does): fine for the challenge, no SSO or MFA. A VPN or IP allowlist alone: no per-user identity. |
| **ElastiCache: not used** | Nothing to cache safely: balances, holds and limits must be read under the wallet row lock in PostgreSQL (D007); the rule set is cached in process and invalidated by `LISTEN/NOTIFY`. | A Redis cache or counters would be a second source of truth for money (rejected in spec 003 and D007). Revisit only for non-money data (sessions, rate limits) if measurements show a need. |
| **SQS: not used** | The durable inbox for out-of-order events (settle/debit before reserve) is a PostgreSQL table written in the same transaction as the decision (D008): parking and applying are exactly-once because they share the transaction with the ledger. The provider gets 2xx only after commit, so there is nothing to buffer outside the DB. | SQS between ALB and API: the provider needs a synchronous decision (reserve accept/reject), and moving the inbox to SQS would need an outbox plus deduplication to stay exactly-once (at-least-once delivery), adding a second durability boundary. Revisit only if settlement bursts outgrow the DB, as a queue in front of `settle` with the same idempotency keys. |

## Spec guarantees and which piece delivers them

The guarantees that make the challenge pass or fail are **the application's and PostgreSQL's**, not AWS's. AWS adds availability and durability around them; none of it is needed for correctness, and none of it would make a wrong design correct.

| Guarantee (spec) | Delivered by the app / PostgreSQL | What AWS adds |
|---|---|---|
| **Money consistency**: balance never negative, rejected bet leaves balance intact, limits hold under same-player bursts (001 CA-1, CA-2; 003 CA-1, CA-2, CA-11) | One PL/pgSQL transaction: `SELECT ... FOR UPDATE` on the wallet row, `CHECK (balance >= 0, held >= 0, held <= balance)`, append-only ledger, event liability row (K = 1) checked under lock, reconciliation query. | Nothing for correctness. RDS gives a managed PostgreSQL with the same semantics; RDS Proxy must not break transactions (single-statement calls, no pinning). |
| **Retries and idempotency**: no duplicate movement before/after response, after restart, concurrent duplicates; same key + different payload rejected (001 CA-3; 003 CA-3 to CA-5) | Unique key `(operation, reserveId)` with `INSERT ... ON CONFLICT`, stored response with payload hash, `409 IDEMPOTENCY_CONFLICT`. | ALB retries are not relied on; the provider's own retries land on any task and hit the stored response. |
| **Out-of-order results**: settle before debit, events before reserve (001 CA-4; 003 CA-6, CA-7) | Implicit debit in the settle transaction; `inbox_events` table and cancel tombstones, applied when the reserve commits (D008); `dead_letters` after 24 h. | Nothing (no SQS by design, see above). |
| **Durability**: nothing the provider was told succeeded is lost (003 Durability, CA-8; 005 CA-3) | 2xx only after `COMMIT` with `synchronous_commit = on`; no in-memory queue. | **RDS Multi-AZ** synchronous replication: the commit is on storage in two AZs; automated backups and point-in-time recovery (7 days). |
| **p99 < 300 ms at 1,000 req/s** (001 CA-5; 003 CA-13) | One DB round trip per operation, microsecond locks, cached rule set, load shedding with `503 OVERLOADED`. | Fargate autoscaling (3-6 API tasks), RDS Proxy pooling, the provider path skips the CDN hop; instance sized with headroom (db.r7g.xlarge). Must be re-measured on AWS with the k6 scenarios of spec 005 before trusting the number. |
| **Instance loss**: keep answering if one instance dies, restart loses nothing (001 CA-6; 005 CA-2) | Stateless tasks, graceful shutdown drains in-flight requests (005 CA-6), idempotent operations make retries safe. | ALB health checks remove a dead task; ECS replaces it; 3 AZs so an AZ loss leaves 2/3 of capacity while autoscaling refills; RDS Multi-AZ automatic failover for the database (about 1-2 minutes of DB unavailability, during which the API sheds load and the provider retries). |

## Failure paths

None of these can move money twice: every operation is idempotent and the database decides.

| What fails | What happens | What the provider or player sees |
|---|---|---|
| An API task dies | The ALB marks it unhealthy after failed checks and stops routing to it, ECS starts a replacement, the other tasks (3 always, one per AZ) take the load | A failed call is retried by the client and resolves to the stored response |
| A web task dies | Same: ALB health check, ECS replacement, the other of the 2 always-on tasks serves; the BFF holds no money state | A page or BFF call is retried, bets are idempotent API calls |
| RDS primary fails or restarts | Multi-AZ promotes the standby (automatic failover); RDS Proxy keeps client connections and reconnects to the new primary; `/ready` fails meanwhile and the API answers 503 with `Retry-After` | In-flight transactions abort and are never half-applied; the provider retries |
| One AZ is lost | Tasks of the other two AZs keep serving, if the primary was in the lost AZ the standby is promoted, otherwise the primary is unaffected | Brief errors, then normal |
| Bad data or a bad deploy | RDS point-in-time recovery (7 days) into a new instance; the BOSGAME stack restores the nightly `pg_dump` instead | An operator action, not a failover |
| Tunnel connector down | Not applicable: there is no tunnel on AWS; CloudFront and the ALB are managed and span AZs (the BOSGAME stack has two `cloudflared` connectors for this) | |

## Monthly cost, as in the diagram

Same totals as the README table and `docs/aws-cost.md` (On-Demand, public price list of 2026-12-17): **us-east-1 $1,742.50, sa-east-1 $2,728.94 (+57%)**. The two lines named in the diagram (API tasks, logs and metrics) are $97 and $180 in us-east-1, $167 and $289 in sa-east-1.

## Known limits

- One writer (the RDS primary) is the throughput ceiling for money operations. Vertical scaling (larger instance) is the first lever; splitting wallets by player across databases is the next and is out of scope.
- A Multi-AZ failover is not zero-downtime: in-flight transactions abort (never half-applied) and the provider retries.
- Single region: a region outage stops the service. A second region would need an async replica and a planned, manual promotion to keep the single-writer money model.

## Differences from the deployed BOSGAME stack (checked against the code)

| BOSGAME (`infra/prod`) | This AWS design | Why |
|---|---|---|
| The provider API is reachable on the play host (`/v1/*`) and on the loopback port | Only on `api.<domain>` (ALB, regional WAF); the browser hosts never route `/v1/*` | The provider path skips the CDN hop and the browser hosts expose nothing but the front and the BFFs. |
| `/docs` (Swagger UI) and `/openapi.yaml` on the play host, served by the API (D189) | Not in this design: the play host sends no path to the API. To keep them, one ALB rule for the two paths, or serve them on `api.<domain>` | Added to the demo after the design |
| Caddy `:8081` internal listener for the web BFF | ECS Service Connect between web and API tasks | Same role: web reaches the API privately and sends the visitor address. |
| Two cloudflared connectors, one tunnel, both hostnames | Two CloudFront distributions, one ALB, three alias records | Managed edge instead of a tunnel from a home server. |
| Simulator control on the back office host, sticky by cookie to one web replica | Not deployed on AWS (demo tool, not costed); if wanted, a dedicated web target group with ALB stickiness behind the back office host | The run lives in one replica's memory (D907). |
| Single Postgres, nightly `pg_dump` | RDS Multi-AZ, automated backups with 7-day PITR | The known weakness of the BOSGAME deploy. |
