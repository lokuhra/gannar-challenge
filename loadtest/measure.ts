// T18 measurement sampler (D118): run it next to a k6 scenario on the T14 stack to see where the
// reserve time goes. Usage: node loadtest/measure.ts <label> [--seconds 330]
// Every 0.5 s: pg_stat_activity (state, wait event) of the API connections and the ungranted locks
// of pg_locks; every 2 s the pool gauges of each replica (/metrics on 3001-3003); every ~3 s
// `docker stats`. At the end: pg_stat_statements top statements (nested ones included), pg_stat_wal,
// commits, the API stage histograms and the in-function db time stored in `decisions.timings`.
// Resets pg_stat_statements, pg_stat_wal and the database counters at the start.
// Writes docs/test-evidence/<stamp>-T18-measure-<label>.md. Host Node, no dependencies; psql runs
// inside the Postgres container (conventions/09).
import { spawn, spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const PG = 'gannar-stack-postgres-1';
const PSQL = ['exec', '-i', PG, 'psql', '-U', 'gannar', '-d', 'gannar'];
const REPLICAS = [3001, 3002, 3003];
const POOL_EVERY_MS = 2000;
const STATS_PAUSE_MS = 3000;
const root = path.resolve(import.meta.dirname, '..');

type Counts = Record<string, number>;

interface Samples {
  count: number;
  readonly activity: Counts;
  readonly lockWaits: Counts;
  readonly poolWaiting: number[];
  readonly poolTotal: number[];
  readonly cpu: Record<string, number[]>;
}

function psql(sql: string, table = false): string {
  const flags = table ? ['-P', 'pager=off'] : ['-At'];
  const result = spawnSync('docker', [...PSQL, ...flags], { input: sql, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}

function sampleSql(seconds: number): string {
  return `SELECT json_build_object(
  'activity', (SELECT coalesce(json_object_agg(k, n), '{}') FROM (
     SELECT coalesce(state, '-') || ' / ' || coalesce(wait_event_type, 'CPU') || ':' || coalesce(wait_event, '-') AS k,
            count(*) AS n
     FROM pg_stat_activity WHERE application_name LIKE 'gannar-api:%' GROUP BY 1) a),
  'lockWaits', (SELECT coalesce(json_object_agg(k, n), '{}') FROM (
     SELECT l.locktype || ':' || coalesce(c.relname, '-') AS k, count(*) AS n
     FROM pg_locks l LEFT JOIN pg_class c ON c.oid = l.relation WHERE NOT l.granted GROUP BY 1) w))
\\watch i=0.5 c=${String(seconds * 2)}
`;
}

function add(into: Counts, from: Counts): void {
  for (const [key, value] of Object.entries(from)) into[key] = (into[key] ?? 0) + value;
}

function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0;
}

async function scrape(port: number): Promise<string> {
  try {
    return await (await fetch(`http://127.0.0.1:${String(port)}/metrics`)).text();
  } catch {
    return '';
  }
}

function metricValue(text: string, series: string): number {
  const line = text.split('\n').find((l) => l.startsWith(`${series} `));
  return line === undefined ? 0 : Number(line.slice(series.length + 1));
}

/** Streams psql `\watch` output into the samples; resolves when psql exits. */
function startActivitySampler(seconds: number, samples: Samples): Promise<void> {
  const sampler = spawn('docker', [...PSQL, '-At'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const closed = new Promise<void>((resolve) => {
    sampler.on('close', () => {
      resolve();
    });
  });
  sampler.stdin.end(sampleSql(seconds));
  let buffer = '';
  sampler.stdout.setEncoding('utf8');
  sampler.stdout.on('data', (chunk: string) => {
    buffer += chunk;
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines.map((l) => l.trim()).filter((l) => l.startsWith('{'))) {
      const sample = JSON.parse(line) as { activity: Counts; lockWaits: Counts };
      add(samples.activity, sample.activity);
      add(samples.lockWaits, sample.lockWaits);
      samples.count += 1;
    }
  });
  return closed;
}

async function samplePool(samples: Samples): Promise<void> {
  const texts = await Promise.all(REPLICAS.map(scrape));
  const sum = (state: string): number =>
    texts.reduce((s, t) => s + metricValue(t, `gannar_db_pool_connections{state="${state}"}`), 0);
  samples.poolWaiting.push(sum('waiting'));
  samples.poolTotal.push(sum('total'));
}

function sampleCpu(samples: Samples): void {
  const format = ['stats', '--no-stream', '--format', '{{.Name}}\t{{.CPUPerc}}'];
  const stats = spawnSync('docker', format, { encoding: 'utf8' });
  for (const line of stats.stdout.split('\n')) {
    const [name, value] = line.split('\t');
    if (name === undefined || value === undefined) continue;
    (samples.cpu[name] ??= []).push(Number(value.replace('%', '')));
  }
}

async function collect(seconds: number): Promise<Samples> {
  const samples: Samples = {
    count: 0,
    activity: {},
    lockWaits: {},
    poolWaiting: [],
    poolTotal: [],
    cpu: {},
  };
  const activityDone = startActivitySampler(seconds, samples);
  const poolTimer = setInterval(() => void samplePool(samples), POOL_EVERY_MS);
  const until = Date.now() + seconds * 1000;
  while (Date.now() < until) {
    sampleCpu(samples);
    await new Promise((resolve) => setTimeout(resolve, STATS_PAUSE_MS));
  }
  clearInterval(poolTimer);
  await activityDone;
  return samples;
}

/** Mean ms per reserve stage, summed over the replicas' histograms. */
function stageMeans(texts: readonly string[]): string {
  const stages = ['parse', 'risk', 'db', 'total'];
  const series = (stage: string, kind: string): number =>
    texts.reduce(
      (s, t) =>
        s +
        metricValue(
          t,
          `gannar_stage_duration_seconds_${kind}{operation="reserve",stage="${stage}"}`,
        ),
      0,
    );
  const means = stages.map(
    (stage) =>
      `${stage} ${((1000 * series(stage, 'sum')) / Math.max(1, series(stage, 'count'))).toFixed(2)}`,
  );
  return `${means.join(', ')} (count ${String(series('total', 'count'))})`;
}

const STATEMENTS_SQL = `SELECT calls, round(total_exec_time::numeric, 0) AS total_ms,
  round(mean_exec_time::numeric, 3) AS mean_ms, round(max_exec_time::numeric, 1) AS max_ms,
  left(regexp_replace(query, '\\s+', ' ', 'g'), 110) AS query
FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 25;`;
const WAL_SQL = `SELECT wal_records, wal_bytes, wal_buffers_full, wal_write, wal_sync,
  round(wal_write_time::numeric, 0) AS write_ms, round(wal_sync_time::numeric, 0) AS sync_ms,
  round((wal_sync_time / nullif(wal_sync, 0))::numeric, 3) AS ms_per_sync FROM pg_stat_wal;`;

function inFunctionSql(since: Date): string {
  return `SELECT count(*) AS decisions,
  round(percentile_cont(0.5) WITHIN GROUP (ORDER BY (timings->>'dbMs')::numeric)::numeric, 2) AS fn_p50_ms,
  round(percentile_cont(0.99) WITHIN GROUP (ORDER BY (timings->>'dbMs')::numeric)::numeric, 2) AS fn_p99_ms,
  round(max((timings->>'dbMs')::numeric), 1) AS fn_max_ms
FROM decisions WHERE created_at >= '${since.toISOString()}';`;
}

function countsTable(title: string, header: string, counts: Counts, samples: number): string[] {
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  return [
    `## ${title}`,
    '',
    `| ${header} | mean per sample |`,
    '|---|---|',
    ...(rows.length === 0
      ? ['| none | 0 |']
      : rows.map(([k, n]) => `| ${k} | ${(n / Math.max(1, samples)).toFixed(3)} |`)),
    '',
  ];
}

function cpuTable(cpu: Record<string, number[]>): string[] {
  const rows = Object.entries(cpu).map(([name, values]) => {
    const mean = values.reduce((s, v) => s + v, 0) / values.length;
    return `| ${name} | ${mean.toFixed(0)} | ${Math.max(...values).toFixed(0)} |`;
  });
  return [
    '## Container CPU % (docker stats; 100% = one core; the unnamed one is k6)',
    '',
    '| container | mean | max |',
    '|---|---|---|',
    ...rows,
    '',
  ];
}

const fenced = (title: string, body: string): string[] => [
  `## ${title}`,
  '',
  '```',
  body,
  '```',
  '',
];

interface Report {
  readonly label: string;
  readonly seconds: number;
  readonly startedAt: Date;
  readonly commits: number;
  readonly samples: Samples;
  readonly metrics: readonly string[];
}

function render(report: Report): string {
  const { samples, metrics, seconds } = report;
  const shed = metrics.reduce((s, t) => s + metricValue(t, 'gannar_requests_shed_total'), 0);
  const { poolWaiting: waiting, poolTotal: total } = samples;
  return [
    `# T18 measurement: ${report.label}`,
    '',
    `Started ${report.startedAt.toISOString()}, ${String(seconds)} s, ${String(samples.count)} samples of pg_stat_activity/pg_locks every 0.5 s.`,
    '',
    `- Commits in the window: ${String(report.commits)} (${(report.commits / seconds).toFixed(0)}/s).`,
    `- Requests shed (503) by the replicas since they started: ${String(shed)}.`,
    `- Pool (3 replicas summed, every 2 s): waiting p50 ${String(percentile(waiting, 50))}, p95 ${String(percentile(waiting, 95))}, max ${String(Math.max(0, ...waiting))}; open connections p50 ${String(percentile(total, 50))}, max ${String(Math.max(0, ...total))}.`,
    `- API reserve stages (mean ms over the replicas' lifetime): ${stageMeans(metrics)}.`,
    '',
    ...countsTable(
      'API connections by state and wait event',
      'state / wait',
      samples.activity,
      samples.count,
    ),
    ...countsTable('Ungranted locks', 'locktype:relation', samples.lockWaits, samples.count),
    ...cpuTable(samples.cpu),
    ...fenced(
      'In-function db time (decisions.timings.dbMs: wallet_reserve body incl. lock waits, before commit)',
      psql(inFunctionSql(report.startedAt), true),
    ),
    ...fenced('WAL (pg_stat_wal since reset)', psql(WAL_SQL, true)),
    ...fenced(
      'pg_stat_statements top 25 by total time (track = all: nested statements of the functions included)',
      psql(STATEMENTS_SQL, true),
    ),
  ].join('\n');
}

const COMMITS_SQL = "SELECT xact_commit FROM pg_stat_database WHERE datname = 'gannar'";

async function main(): Promise<void> {
  const label = process.argv[2];
  if (label === undefined || !/^[A-Za-z0-9_-]+$/.test(label)) {
    throw new Error('Usage: node loadtest/measure.ts <label> [--seconds 330]');
  }
  const flag = process.argv.indexOf('--seconds');
  const seconds = flag > 0 ? Number(process.argv[flag + 1]) : 330;
  psql(
    "CREATE EXTENSION IF NOT EXISTS pg_stat_statements; SELECT pg_stat_statements_reset(); SELECT pg_stat_reset_shared('wal'); SELECT pg_stat_reset();",
  );
  const commitsBefore = Number(psql(COMMITS_SQL));
  const startedAt = new Date();
  const samples = await collect(seconds);
  const commits = Number(psql(COMMITS_SQL)) - commitsBefore;
  const metrics = await Promise.all(REPLICAS.map(scrape));
  const stamp = startedAt.toISOString().replace(/[-:]/g, '').slice(0, 13);
  const file = path.join(root, 'docs', 'test-evidence', `${stamp}-T18-measure-${label}.md`);
  writeFileSync(file, render({ label, seconds, startedAt, commits, samples, metrics }));
  console.log(`saved ${path.relative(root, file)}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
