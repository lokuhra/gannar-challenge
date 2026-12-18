# AWS monthly cost (diagram 2)

Architecture: `docs/diagrams/02-aws-production.md`. Load from the brief (`specs/001`): peaks above 1,000 provider requests/s in big matches and up to 20,000 results per minute at match end.

**Headline (On-Demand, no free tiers, USD before tax): us-east-1 about $1,743/month, sa-east-1 about $2,729/month (+57%).**

Prices were taken on **2026-12-17** from the public AWS Price List (`https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/<service>/current/<region>/index.json`, On-Demand terms). Every unit price below was read from those files; none is estimated. The NAT gateway price quoted for comparison was read from the `AmazonEC2` offer file by hand (too large for the script). Run logs: `docs/test-evidence/*-T29-aws-cost-pass.txt` (first version), `*-T48a-aws-cost-pass.txt` (two hostnames: only the WAF lines changed, +$9 per region).

## Assumptions

| Assumption | Value | Why |
|---|---|---|
| Peak load | 1,000 req/s for 3 h/day, 30 days | Brief: >1,000 req/s in big matches; match windows. Settlement bursts (20,000/min = 333 req/s for about 1 min per match end) fall inside the peak envelope. |
| Off-peak load | 50 req/s average for 21 h/day | Assumption; drives logs, WAF and storage more than compute. |
| Provider requests per month | **437.4 million** | `(1000 x 3 + 50 x 21) x 3600 x 30` |
| Bytes per provider request | 0.7 KB in, 0.8 KB out; 2 KB app <-> DB | JSON bodies of `contracts/openapi.yaml` plus headers. |
| DB growth | 0.8 KB stored per request, 2 monthly partitions hot | Ledger, bet, decision, idempotency rows and indexes. Older partitions exported (archive storage not priced). |
| API tasks | Fargate ARM64, 1 vCPU / 2 GB, 3 tasks always (1 per AZ), 6 at peak | ~250 req/s per task at peak with headroom; N+1 per AZ. |
| Web tasks | Fargate ARM64, 0.5 vCPU / 1 GB, 2 always, 4 at peak | Front and back office only; light. |
| Database | RDS PostgreSQL db.r7g.xlarge (4 vCPU, 32 GiB) Multi-AZ, 800 GB gp3 | gp3 at >= 400 GB includes 12,000 IOPS / 500 MiBps, enough for ~1,000 commits/s with group commit; no extra IOPS bought. Backups within the free allocation (= provisioned storage) for 7-day PITR. |
| Hot path | One PL/pgSQL call per operation; event liability is **one row per event by default (K = 1)**, sharded only if measured contention requires it (`specs/002`, D010) | Same design as the BOSGAME deploy; the DB instance is sized for it with headroom. |
| RDS Proxy | billed per vCPU of the instance (4) | |
| Load balancer | 1 ALB, 3 public IPv4 addresses, 5.4 LCU at peak (1.5 KB x 1,000 req/s = 5.4 GB/h processed bytes), 0.3 LCU off-peak | Processed bytes is the dominant LCU dimension; connections are kept alive. |
| CloudFront | Two distributions, one per public hostname (play host, back office host), no extra distribution fee; front and back office only: 200 GB and 5 million HTTPS requests per month in total; viewers on the same continent as the region (US edges for us-east-1, South America edges for sa-east-1) | The provider API does not go through CloudFront (see the diagram doc). |
| WAF | 3 web ACLs (CloudFront play host, CloudFront back office host, regional ALB for the provider), 13 rules (9 + 4 for the back office ACL: IP allowlist, rate, two managed groups), every provider and web request inspected | The two-hostname split of the deployed stack (D914) adds one ACL and its rules: +$9/month. Amazon Cognito for operator SSO is optional and not in the total (inside its free tier at a handful of operators). |
| No NAT gateway | 5 interface endpoints (ecr.api, ecr.dkr, logs, secretsmanager, xray) x 3 AZs, 320 GB processed; S3 through the free gateway endpoint | NAT for comparison: $0.045/h + $0.045/GB (us-east-1), $0.093/h + $0.093/GB (sa-east-1), per AZ. |
| Data transfer | 350 GB of API responses to the internet; cross-AZ app <-> DB for 2/3 of tasks, billed $0.01/GB each way | Multi-AZ replication traffic is not billed. |
| Logs | 0.6 KB JSON decision line per request (262 GB/month), Standard class, 30-day retention | conventions/06. |
| Metrics, alarms, traces | 60 EMF custom metrics, 15 alarms, X-Ray 1% sampling | |
| Secrets, ECR, DNS | 4 secrets, 20,000 API calls; 5 GB images; 1 hosted zone (alias queries free) | |
| Pricing model | On-Demand, all free tiers ignored, simulator not deployed (demo tool) | Conservative. |

## Monthly cost

| Item | Quantity / month | us-east-1 unit | us-east-1 USD | sa-east-1 unit | sa-east-1 USD |
|---|---|---|---|---|---|
| Fargate API vCPU | 2,460 vCPU-h | 0.03238 | $79.65 | 0.0557 | $137.02 |
| Fargate API memory | 4,920 GB-h | 0.00356 | $17.52 | 0.00612 | $30.11 |
| Fargate web vCPU | 820 vCPU-h | 0.03238 | $26.55 | 0.0557 | $45.67 |
| Fargate web memory | 1,640 GB-h | 0.00356 | $5.84 | 0.00612 | $10.04 |
| RDS PostgreSQL db.r7g.xlarge Multi-AZ | 730 h | 0.956 | $697.88 | 1.52004 | $1,109.63 |
| RDS gp3 storage Multi-AZ | 800 GB-mo | 0.23 | $184.00 | 0.438 | $350.40 |
| RDS Proxy | 2,920 vCPU-h | 0.015 | $43.80 | 0.03 | $87.60 |
| ALB hours | 730 h | 0.0225 | $16.43 | 0.034 | $24.82 |
| ALB LCU | 678 LCU-h | 0.008 | $5.42 | 0.011 | $7.46 |
| Public IPv4 (ALB) | 2,190 IP-h | 0.005 | $10.95 | 0.005 | $10.95 |
| CloudFront data out | 200 GB | 0.085 | $17.00 | 0.11 | $22.00 |
| CloudFront HTTPS requests | 5,000,000 req | 0.000001 | $5.00 | 0.0000022 | $11.00 |
| WAF web ACLs | 3 ACL-mo | 5 | $15.00 | 5 | $15.00 |
| WAF rules | 13 rule-mo | 1 | $13.00 | 1 | $13.00 |
| WAF requests | 442,400,000 req | 0.0000006 | $265.44 | 0.0000006 | $265.44 |
| VPC interface endpoints | 10,950 endpoint-AZ-h | 0.01 | $109.50 | 0.021 | $229.95 |
| VPC endpoint data processed | 320 GB | 0.01 | $3.20 | 0.01 | $3.20 |
| Data out to internet (API responses) | 350 GB | 0.09 | $31.49 | 0.15 | $52.49 |
| Cross-AZ app <-> DB (billed both ways) | 1,166 GB | 0.01 | $11.66 | 0.01 | $11.66 |
| CloudWatch Logs ingestion (Standard) | 262 GB | 0.5 | $131.22 | 0.9 | $236.20 |
| CloudWatch Logs storage | 262 GB-mo | 0.03 | $7.87 | 0.0408 | $10.71 |
| CloudWatch custom metrics (EMF) | 60 metric-mo | 0.3 | $18.00 | 0.3 | $18.00 |
| CloudWatch alarms | 15 alarm-mo | 0.1 | $1.50 | 0.135 | $2.03 |
| X-Ray traces stored | 4,374,000 traces | 0.000005 | $21.87 | 0.000005 | $21.87 |
| Secrets Manager secrets | 4 secret-mo | 0.4 | $1.60 | 0.4 | $1.60 |
| Secrets Manager API calls | 20,000 calls | 0.000005 | $0.10 | 0.000005 | $0.10 |
| ECR storage | 5 GB-mo | 0.1 | $0.50 | 0.1 | $0.50 |
| Route 53 hosted zone | 1 zone-mo | 0.5 | $0.50 | 0.5 | $0.50 |
| **Total** | | | **$1,742.50** | | **$2,728.94** |

Price list publication dates of the files used: RDS and CloudWatch 2026-12-17, Data Transfer 2026-12-16, VPC 2026-12-14, ECS/ELB/X-Ray/Secrets Manager/ECR/Route 53 2026-12-10, WAF 2026-12-03, CloudFront 2026-10-19.

## Reading the numbers

- **The database is 53-57% of the bill** (instance + storage + proxy: $926 us-east-1, $1,548 sa-east-1). That is the right place for the money: it is the only stateful, money-critical piece. Compute is cheap because the hot path is one DB round trip.
- **WAF requests and decision logs scale with traffic** ($397 / $502 together). Levers: sample or move the decision log line to the Infrequent Access class ($0.25/GB us-east-1, $0.45/GB sa-east-1; the decision row in PostgreSQL already explains every rejection), and scope the regional WAF to an IP allowlist only.
- **sa-east-1 costs ~57% more** for the same design. Choose it anyway if players and the provider are in Latin America: it saves ~110-130 ms of round trip per request against us-east-1, which matters for a 300 ms p99. CloudFront prices follow the viewers' location, not the origin region.
- Savings not applied: a 1-year RDS reservation and a Compute Savings Plan for the Fargate baseline cut the steady part by roughly 30-40%; Aurora PostgreSQL would change the DB lines (faster failover, I/O-priced storage).
- Free tiers ignored: about 100 GB/month of internet data out, the first 10 custom metrics and alarms, 100,000 X-Ray traces, 5 GB of logs.

## How to recompute

The script reads the public price list and recomputes every line with the assumptions above:

```
node docs/diagrams/02-aws-cost.ts [cacheDir]
```

(host Node 24, dependency-free, like `scripts/evidence.ts`; downloads about 60 MB of offer files on the first run into `cacheDir`, default the OS temp folder). To change an assumption, edit the `A` object at the top of the script and run it again; to change a price lookup, edit the usage type in `monthly()`. Save the run with `node scripts/evidence.ts T48a aws-cost -- node docs/diagrams/02-aws-cost.ts`.

Formulas used (H = 730 h/month, P = peak hours per month = 3 x 30 = 90):

- Requests R = (peakRps x peakHours + offPeakRps x (24 - peakHours)) x 3600 x days
- Fargate task-hours = min x H + (peak - min) x P; vCPU-h = task-hours x vCPU; GB-h = task-hours x GB
- RDS = H x instance price + storage GB x GB-month price; RDS Proxy = vCPU x H x price
- ALB = H x hour price + (peakLCU x P + offPeakLCU x (H - P)) x LCU price; IPv4 = addresses x H x price
- WAF = ACLs x 5 + rules x 1 + (R + web requests) x request price
- Endpoints = endpoints x AZs x H x hour price + GB processed x GB price
- Bytes-based lines = R x bytes per request / 1e9 x price per GB (cross-AZ: x 2/3 of tasks x 2 directions)
- X-Ray = R x sampling x trace price; logs = R x 0.6 KB x (ingestion + storage price)

Manual check of a single price: open the offer file above and search for the usage type in the table (for example `SAE1-Multi-AZUsage:db.r7g.xl` in `AmazonRDS/current/sa-east-1/index.json`), then read its On-Demand `pricePerUnit.USD`.
