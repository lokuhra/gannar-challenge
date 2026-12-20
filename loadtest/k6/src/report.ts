// Pure helpers of `loadtest/run.ts` (argument parsing, summary reading, the evidence note). No k6 API here.

/** k6 official image, pinned by digest (v2.4.0, TypeScript run natively); T16 run.ts and T17 chaos. */
export const K6_IMAGE =
  'grafana/k6@sha256:3d8e5c7f1d53ec59408c2ffbd9943602a0985ffcbd4a2430ec00f3ffca89796e';

export interface ScenarioInfo {
  name: string;
  /** Default `LOAD_RATE` and its unit, as the scenario file defines them. */
  defaultRate: number;
  unit: string;
  defaultDuration: string;
}

export const SCENARIOS: readonly ScenarioInfo[] = [
  { name: 'reserve-1000rps', defaultRate: 1000, unit: 'req/s', defaultDuration: '5m' },
  { name: 'hot-event', defaultRate: 1000, unit: 'req/s', defaultDuration: '1m' },
  { name: 'same-player-burst', defaultRate: 400, unit: 'iterations', defaultDuration: '10s' },
  { name: 'retry-storm', defaultRate: 50, unit: 'groups/s', defaultDuration: '1m' },
  { name: 'settle-storm', defaultRate: 20_000, unit: 'settles/min', defaultDuration: '1m' },
];

export interface RunArgs {
  scenarios: string[];
  rate?: number;
  /** Multiplies each scenario's default rate (units differ, so `all` scales instead of overriding). */
  scale?: number;
  duration?: string;
}

/** `all | <scenario>` plus optional `--rate N` and `--duration 30s|5m|1h`. */
export function parseArgs(argv: readonly string[]): RunArgs {
  const [target, ...rest] = argv;
  const names = SCENARIOS.map((s) => s.name);
  if (target === undefined)
    throw new Error(`usage: run.ts all|${names.join('|')} [--rate N] [--duration 5m]`);
  if (target !== 'all' && !names.includes(target)) throw new Error(`unknown scenario "${target}"`);
  const args: RunArgs = { scenarios: target === 'all' ? names : [target] };
  for (let index = 0; index < rest.length; index += 2) {
    const flag = rest[index];
    const value = rest[index + 1] ?? '';
    if (flag === '--scale' && Number(value) > 0 && Number(value) <= 1) args.scale = Number(value);
    else if (flag === '--rate' && Number.isFinite(Number(value)) && Number(value) > 0)
      args.rate = Number(value);
    else if (flag === '--duration' && /^\d+(s|m|h)$/.test(value)) args.duration = value;
    else
      throw new Error(
        `bad option ${String(flag)} ${value} (--rate N, --scale 0..1, --duration 30s|5m|1h)`,
      );
  }
  return args;
}

/** `--rate` wins, then `--scale` of the default, then the default. */
export function effectiveRate(info: ScenarioInfo, args: RunArgs): number {
  return args.rate ?? Math.round(info.defaultRate * (args.scale ?? 1));
}

/** The k6 container reaches a service on the host through host.docker.internal. */
export function containerUrl(url: string): string {
  return url.replace(/\/\/(127\.0\.0\.1|localhost)(?=[:/]|$)/, '//host.docker.internal');
}

export interface Summary {
  metrics: Record<
    string,
    { values: Record<string, number>; thresholds?: Record<string, { ok: boolean }> }
  >;
}

export interface FailedThreshold {
  metric: string;
  expression: string;
}

export function failedThresholds(summary: Summary): FailedThreshold[] {
  return Object.entries(summary.metrics).flatMap(([metric, data]) =>
    Object.entries(data.thresholds ?? {})
      .filter(([, result]) => !result.ok)
      .map(([expression]) => ({ metric, expression })),
  );
}

export interface ReconciliationResult {
  status: 'OK' | 'MISMATCH';
  walletsChecked: number;
  mismatches: number;
  negativeBalances: number;
  exposureBreaches: number;
}

export interface Container {
  publishedPorts: number[];
  project: string;
  service: string;
}

/** `docker ps --format` string that `parseContainers` reads. */
export const CONTAINER_FORMAT =
  '{{.Ports}}|{{.Label "com.docker.compose.project"}}|{{.Label "com.docker.compose.service"}}';

export function parseContainers(output: string): Container[] {
  return output.split('\n').map((line) => {
    const [ports = '', project = '', service = ''] = line.trim().split('|');
    const publishedPorts = [...ports.matchAll(/:(\d+)->/g)].map((match) => Number(match[1]));
    return { publishedPorts, project, service };
  });
}

/** What answered at the target URL, as far as the runner can see from this machine. */
export interface Target {
  remote: boolean;
  /** The load went through a balancer in front of more than one API replica. */
  multiReplica: boolean;
  description: string;
}

export function describeTarget(apiUrl: string, containers: readonly Container[]): Target {
  const url = new URL(apiUrl);
  if (!['127.0.0.1', 'localhost', 'host.docker.internal'].includes(url.hostname))
    return {
      remote: true,
      multiReplica: false,
      description: 'a remote URL; the runner cannot see what runs behind it.',
    };
  const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
  const hit = containers.find((c) => c.publishedPorts.includes(port));
  const local = { remote: false, multiReplica: false };
  if (hit === undefined || hit.project === '')
    return {
      ...local,
      description: `a service on this machine, not identified (no compose container publishes port ${String(port)}).`,
    };
  const replicas = containers.filter(
    (c) => c.project === hit.project && /^api-\d+$/.test(c.service),
  ).length;
  if (hit.service === 'caddy' && replicas > 1)
    return {
      remote: false,
      multiReplica: true,
      description: `the local multi-replica stack (compose project \`${hit.project}\`): Caddy in front of ${String(replicas)} API replicas running when the run started, load generator on the same machine.`,
    };
  return {
    ...local,
    description: `the compose service \`${hit.service}\` of project \`${hit.project}\`, directly (no load balancer in front of replicas), load generator on the same machine.`,
  };
}

function doesNotProve(target: Target): string {
  const gaps = [
    ...(target.multiReplica
      ? ['behaviour with replicas on separate hosts']
      : [
          target.remote
            ? 'which topology answered (replicas, balancer)'
            : 'behaviour on the multi-replica stack',
        ]),
    'behaviour under chaos (this runner stops no container)',
    ...(target.remote ? [] : ['behaviour from a remote client over the public tunnel']),
  ];
  return `**Does not prove:** ${gaps.join('; ')}. A run below the full rate (see the rate above) shows the suite works, not the SLO at 1,000 req/s.`;
}

export interface RunReport {
  scenario: string;
  commit: string;
  startedAt: string;
  params: { rate: number; duration: string; apiUrl: string };
  target: Target;
  summary: Summary;
  /** Result after the run; null when the endpoint could not be read. */
  reconciliation: ReconciliationResult | null;
}

export function reconciliationClean(result: ReconciliationResult | null): boolean {
  return (
    result !== null &&
    result.status === 'OK' &&
    result.mismatches === 0 &&
    result.negativeBalances === 0 &&
    result.exposureBreaches === 0
  );
}

export function runPassed(report: RunReport): boolean {
  return (
    failedThresholds(report.summary).length === 0 && reconciliationClean(report.reconciliation)
  );
}

const PROOF: Record<string, string> = {
  'reserve-1000rps':
    'p99 reserve and debit latency and zero 5xx under mixed provider traffic at the offered rate (spec 003 CA-13, CA-5).',
  'hot-event':
    'reserve latency when every bet of every player charges the same event liability counter (T54, D139).',
  'same-player-burst':
    'no more bets accepted than the balance can hold, and no negative balance, when one player is hit concurrently (spec 003 CA-2).',
  'retry-storm':
    'concurrent duplicates of reserve, debit and settle apply once and replay the stored answer (spec 003 CA-3).',
  'settle-storm':
    'the settlement rate (20,000 per minute at full rate) is absorbed with p99 under the SLO, including implicit debit (spec 003 CA-4).',
};

const NUMBER = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1, useGrouping: false });

function latencyRows(summary: Summary): string[] {
  return Object.entries(summary.metrics)
    .filter(([name]) => name.startsWith('http_req_duration{endpoint:'))
    .map(([name, data]) => {
      const endpoint = name.slice('http_req_duration{endpoint:'.length, -1);
      const v = data.values;
      return `| ${endpoint} | ${NUMBER.format(v['med'] ?? 0)} | ${NUMBER.format(v['p(95)'] ?? 0)} | ${NUMBER.format(v['p(99)'] ?? 0)} | ${NUMBER.format(v['max'] ?? 0)} |`;
    });
}

/** The short note saved next to the k6 summary JSON (conventions/04). */
export function renderMarkdown(report: RunReport): string {
  const failed = failedThresholds(report.summary);
  const verdict = runPassed(report) ? 'PASS' : 'FAIL';
  const requests = report.summary.metrics['http_reqs']?.values;
  const rec = report.reconciliation;
  const lines = [
    `# k6 run: ${report.scenario}`,
    '',
    `**${verdict}** - commit \`${report.commit}\`, started ${report.startedAt}.`,
    '',
    `- Target: \`${report.params.apiUrl}\`; rate ${String(report.params.rate)}; duration ${report.params.duration}.`,
    `- Ran against: ${report.target.description}`,
    `- Requests: ${String(requests?.['count'] ?? 0)} (${NUMBER.format(requests?.['rate'] ?? 0)}/s).`,
    `- Thresholds crossed: ${failed.length === 0 ? 'none' : failed.map((f) => `\`${f.metric}\` ${f.expression}`).join('; ')}.`,
    rec === null
      ? '- Reconciliation after the run: **could not be read**.'
      : `- Reconciliation after the run: **${rec.status}** (${String(rec.walletsChecked)} wallets, ${String(rec.mismatches)} mismatches, ${String(rec.negativeBalances)} negative, ${String(rec.exposureBreaches)} cap breaches).`,
    '',
    '| endpoint | p50 ms | p95 ms | p99 ms | max ms |',
    '|---|---|---|---|---|',
    ...latencyRows(report.summary),
    '',
    `**Proves:** ${PROOF[report.scenario] ?? 'see the scenario header.'}`,
    '',
    doesNotProve(report.target),
    '',
  ];
  return lines.join('\n');
}
