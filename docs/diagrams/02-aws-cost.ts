// Recomputes the monthly AWS cost of diagram 2 (docs/aws-cost.md) from the PUBLIC AWS price list.
// Usage (host Node 24, dependency-free, native type stripping):
//   node docs/diagrams/02-aws-cost.ts [cacheDir]
// It downloads the regional offer files from https://pricing.us-east-1.amazonaws.com (On-Demand terms),
// looks up every unit price by usage type, applies the ASSUMPTIONS below and prints a markdown table
// for us-east-1 and sa-east-1 side by side. Change an assumption and run it again.
// Free tiers are ignored on purpose (conservative). Prices are USD, before tax.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const BASE = 'https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws';
const REGIONS = { 'us-east-1': { prefix: 'USE1', edge: 'US' }, 'sa-east-1': { prefix: 'SAE1', edge: 'SA' } } as const;
type Region = keyof typeof REGIONS;

// ---------------------------------------------------------------- assumptions (edit and re-run)
const HOURS_MONTH = 730;
const A = {
  peakRps: 1000, // brief: >1,000 req/s in big matches (provider API)
  peakHoursPerDay: 3, // match windows; settlement bursts (20,000/min = 333 req/s) fall inside them
  offPeakRps: 50, // average outside peaks
  days: 30,
  apiBytesInPerReq: 700, // provider request body + headers
  apiBytesOutPerReq: 800, // stored jsonb response + headers
  dbBytesPerReq: 2000, // app <-> proxy <-> RDS round trip, both directions
  dbStoredBytesPerReq: 800, // ledger/bet/decision/idempotency rows + indexes, average per request
  dbHotMonths: 2, // monthly partitions kept in RDS; older ones are exported (archive not priced)
  logBytesPerReq: 600, // one JSON decision line per request (conventions/06)
  logRetentionMonths: 1,
  traceSampling: 0.01, // X-Ray: 1% of requests
  // ECS on Fargate, Graviton (ARM64), spread over 3 AZs
  api: { cpu: 1, gb: 2, min: 3, peak: 6 }, // ~250 req/s per task at peak with headroom; N+1 per AZ
  web: { cpu: 0.5, gb: 1, min: 2, peak: 4 },
  rdsInstance: 'db.r7g.xlarge', // 4 vCPU, 32 GiB, Multi-AZ (one standby)
  rdsInstanceUsage: 'Multi-AZUsage:db.r7g.xl',
  rdsVcpu: 4, // RDS Proxy is billed per vCPU of the instance behind it
  rdsStorageGb: 800, // gp3 >= 400 GB includes 12,000 IOPS / 500 MiBps baseline, no extra IOPS bought
  albPublicIpv4: 3, // one per AZ
  albPeakLcu: 5.4, // processed bytes dominate: 1,000 req/s x 1.5 KB = 5.4 GB/h = 5.4 LCU
  albOffPeakLcu: 0.3,
  webGbOut: 200, // player front + back office through CloudFront
  webRequests: 5_000_000,
  wafAcls: 3, // CloudFront play host + CloudFront back office host + regional on the ALB (provider API)
  wafRules: 13, // 9 before the host split + 4 of the back office ACL (IP allowlist, rate, two managed groups)
  vpcEndpoints: 5, // ecr.api, ecr.dkr, logs, secretsmanager, xray (S3 gateway endpoint is free)
  azs: 3,
  vpcEndpointGb: 320, // image pulls + logs + traces through the endpoints
  crossAzShare: 2 / 3, // tasks not in the primary DB AZ
  customMetrics: 60,
  alarms: 15,
  secrets: 4,
  secretApiCalls: 20_000,
  ecrGb: 5,
  hostedZones: 1,
};

// ---------------------------------------------------------------- price list access
type Offer = { publicationDate: string; products: Record<string, { productFamily?: string; attributes: Record<string, string> }>; terms: { OnDemand: Record<string, Record<string, { priceDimensions: Record<string, { beginRange: string; unit: string; pricePerUnit: { USD: string } }> }>> } };
const cacheDir = process.argv[2] ?? path.join(tmpdir(), 'aws-price-cache');
mkdirSync(cacheDir, { recursive: true });
const offers = new Map<string, Offer>();
const published: Record<string, string> = {};

async function offer(service: string, region: Region | 'global'): Promise<Offer> {
  const key = `${service}_${region}`;
  const cached = offers.get(key);
  if (cached) return cached;
  const file = path.join(cacheDir, `${key}.json`);
  if (!existsSync(file)) {
    const url = region === 'global' ? `${BASE}/${service}/current/index.json` : `${BASE}/${service}/current/${region}/index.json`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
    writeFileSync(file, await response.text());
  }
  const parsed = JSON.parse(readFileSync(file, 'utf8')) as Offer;
  offers.set(key, parsed);
  published[service] = parsed.publicationDate;
  return parsed;
}

function firstTierPrices(data: Offer, sku: string): number[] {
  const terms = Object.values(data.terms.OnDemand[sku] ?? {});
  return terms
    .flatMap((term) => Object.values(term.priceDimensions))
    .filter((dim) => dim.beginRange === '0')
    .map((dim) => Number(dim.pricePerUnit.USD));
}

// Unit price (USD) of the usage type `<prefix>-<usage>` (or bare `<usage>`), first tier, optional attribute filters.
// eslint-disable-next-line max-params -- positional helper kept short for the many call sites below
async function price(service: string, region: Region, usage: string, filters: Record<string, string> = {}, global = false, prefix?: string): Promise<number> {
  const data = await offer(service, global ? 'global' : region);
  const p = prefix ?? REGIONS[region].prefix;
  const found = new Set<number>();
  for (const [sku, product] of Object.entries(data.products)) {
    const ut = product.attributes.usagetype;
    if (ut !== usage && ut !== `${p}-${usage}`) continue;
    if (!Object.entries(filters).every(([k, v]) => product.attributes[k] === v)) continue;
    for (const value of firstTierPrices(data, sku)) found.add(value);
  }
  const [only] = [...found];
  if (found.size !== 1 || only === undefined) {
    throw new Error(`${service} ${region} ${usage}: expected one price, got [${[...found].join(', ')}]`);
  }
  return only;
}

// ---------------------------------------------------------------- the model
type Line = { item: string; quantity: string; unit: number; cost: number };

async function monthly(region: Region): Promise<Line[]> {
  const peakH = A.peakHoursPerDay * A.days;
  const requests = (A.peakRps * A.peakHoursPerDay + A.offPeakRps * (24 - A.peakHoursPerDay)) * 3600 * A.days;
  const gb = (bytesPerReq: number): number => (requests * bytesPerReq) / 1e9;
  const taskHours = (t: { min: number; peak: number }): number => t.min * HOURS_MONTH + (t.peak - t.min) * peakH;
  const edge = REGIONS[region].edge;
  const lines: Line[] = [];
  const add = (item: string, qty: number, unitLabel: string, unit: number): number =>
    lines.push({ item, quantity: `${round(qty)} ${unitLabel}`, unit, cost: qty * unit });

  const vcpu = await price('AmazonECS', region, 'Fargate-ARM-vCPU-Hours:perCPU');
  const mem = await price('AmazonECS', region, 'Fargate-ARM-GB-Hours');
  add('Fargate API vCPU', taskHours(A.api) * A.api.cpu, 'vCPU-h', vcpu);
  add('Fargate API memory', taskHours(A.api) * A.api.gb, 'GB-h', mem);
  add('Fargate web vCPU', taskHours(A.web) * A.web.cpu, 'vCPU-h', vcpu);
  add('Fargate web memory', taskHours(A.web) * A.web.gb, 'GB-h', mem);

  add(`RDS PostgreSQL ${A.rdsInstance} Multi-AZ`, HOURS_MONTH, 'h', await price('AmazonRDS', region, A.rdsInstanceUsage, { databaseEngine: 'PostgreSQL' }));
  add('RDS gp3 storage Multi-AZ', A.rdsStorageGb, 'GB-mo', await price('AmazonRDS', region, 'RDS:Multi-AZ-GP3-Storage', { databaseEngine: 'PostgreSQL' }));
  add('RDS Proxy', A.rdsVcpu * HOURS_MONTH, 'vCPU-h', await price('AmazonRDS', region, 'RDS:ProxyUsage', { databaseEngine: 'PostgreSQL' }));

  add('ALB hours', HOURS_MONTH, 'h', await price('AWSELB', region, 'LoadBalancerUsage', { operation: 'LoadBalancing:Application' }));
  add('ALB LCU', A.albPeakLcu * peakH + A.albOffPeakLcu * (HOURS_MONTH - peakH), 'LCU-h', await price('AWSELB', region, 'LCUUsage', { operation: 'LoadBalancing:Application' }));
  add('Public IPv4 (ALB)', A.albPublicIpv4 * HOURS_MONTH, 'IP-h', await price('AmazonVPC', region, 'PublicIPv4:InUseAddress'));

  add(`CloudFront data out (${edge} edges)`, A.webGbOut, 'GB', await price('AmazonCloudFront', region, 'DataTransfer-Out-Bytes', {}, true, edge));
  add(`CloudFront HTTPS requests (${edge} edges)`, A.webRequests, 'req', await price('AmazonCloudFront', region, 'Requests-Tier2-HTTPS', {}, true, edge));

  // WAF for CloudFront is a global resource billed at us-east-1 prices; the regional ACL uses the region's price.
  add('WAF web ACLs', A.wafAcls, 'ACL-mo', await price('awswaf', region, 'WebACLV2'));
  add('WAF rules', A.wafRules, 'rule-mo', await price('awswaf', region, 'RuleV2'));
  add('WAF requests', requests + A.webRequests, 'req', await price('awswaf', region, 'RequestV2-Tier1'));

  add('VPC interface endpoints', A.vpcEndpoints * A.azs * HOURS_MONTH, 'endpoint-AZ-h', await price('AmazonVPC', region, 'VpcEndpoint-Hours'));
  add('VPC endpoint data processed', A.vpcEndpointGb, 'GB', await price('AmazonVPC', region, 'VpcEndpoint-Bytes'));
  add('Data out to internet (API responses)', gb(A.apiBytesOutPerReq), 'GB', await price('AWSDataTransfer', region, 'DataTransfer-Out-Bytes', { transferType: 'AWS Outbound' }));
  add('Cross-AZ app <-> DB (billed both ways)', gb(A.dbBytesPerReq) * A.crossAzShare * 2, 'GB', await price('AWSDataTransfer', region, 'DataTransfer-Regional-Bytes'));

  add('CloudWatch Logs ingestion (Standard)', gb(A.logBytesPerReq), 'GB', await price('AmazonCloudWatch', region, 'DataProcessing-Bytes'));
  add('CloudWatch Logs storage', gb(A.logBytesPerReq) * A.logRetentionMonths, 'GB-mo', await price('AmazonCloudWatch', region, 'TimedStorage-ByteHrs'));
  add('CloudWatch custom metrics (EMF)', A.customMetrics, 'metric-mo', await price('AmazonCloudWatch', region, 'CW:MetricMonitorUsage'));
  add('CloudWatch alarms', A.alarms, 'alarm-mo', await price('AmazonCloudWatch', region, 'CW:AlarmMonitorUsage'));
  add('X-Ray traces stored', requests * A.traceSampling, 'traces', await price('AWSXRay', region, 'XRay-TracesStored'));

  add('Secrets Manager secrets', A.secrets, 'secret-mo', await price('AWSSecretsManager', region, 'AWSSecretsManager-Secrets'));
  add('Secrets Manager API calls', A.secretApiCalls, 'calls', await price('AWSSecretsManager', region, 'AWSSecretsManagerAPIRequest'));
  add('ECR storage', A.ecrGb, 'GB-mo', await price('AmazonECR', region, 'TimedStorage-ByteHrs'));
  add('Route 53 hosted zone', A.hostedZones, 'zone-mo', await price('AmazonRoute53', region, 'HostedZone', {}, true, 'none'));
  return lines;
}

function round(n: number): string {
  return n >= 100 ? Math.round(n).toLocaleString('en-US') : n.toLocaleString('en-US', { maximumFractionDigits: 2 });
}
const num = (n: number): string => n.toLocaleString('en-US', { maximumSignificantDigits: 6 });
const usd = (n: number): string => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const us = await monthly('us-east-1');
const sa = await monthly('sa-east-1');
const requests = (A.peakRps * A.peakHoursPerDay + A.offPeakRps * (24 - A.peakHoursPerDay)) * 3600 * A.days;
console.log(`Provider API requests per month: ${requests.toLocaleString('en-US')}\n`);
console.log('| Item | Quantity / month | us-east-1 unit | us-east-1 USD | sa-east-1 unit | sa-east-1 USD |');
console.log('|---|---|---|---|---|---|');
us.forEach((line, i) => {
  const other = sa[i];
  if (!other) throw new Error('region line mismatch');
  console.log(`| ${line.item.replace(/ \((SA|US) edges\)/, '')} | ${line.quantity} | ${num(line.unit)} | ${usd(line.cost)} | ${num(other.unit)} | ${usd(other.cost)} |`);
});
const total = (lines: Line[]): number => lines.reduce((sum, l) => sum + l.cost, 0);
console.log(`| **Total** | | | **${usd(total(us))}** | | **${usd(total(sa))}** |`);
console.log('\nPrice list publication dates:', JSON.stringify(published));
