// Runs one k6 scenario with the per-sample CSV output and prints a per-second timeline: requests,
// dropped iterations, VUs started (vus_max), busy VUs and reserve latency. It says WHEN iterations are
// dropped (T95). Usage: node loadtest/timeline.ts <scenario> [--rate 1000] [--duration 60s]
// [--script-dir dir]. The stack of infra/dev must be up; host Node, k6 in Docker (conventions/09).
import { spawnSync } from 'node:child_process';
import { createReadStream, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { K6_IMAGE } from './k6/src/report.ts';

function flag(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? (process.argv[at + 1] ?? fallback) : fallback;
}

interface Second {
  requests: number;
  dropped: number;
  vusMax: number;
  vus: number;
  latencies: number[];
  /** Longest wait for a connection (k6 http_req_blocked), in ms. */
  blocked: number;
}

/** Runs the scenario writing every sample to `out`/samples.csv; returns the k6 exit code. */
function runK6(out: string): number {
  const scenario = process.argv[2] ?? 'hot-event';
  const scripts = path.resolve(flag('script-dir', path.join(import.meta.dirname, 'k6', 'src')));
  const env: Record<string, string> = {
    API_URL: 'http://host.docker.internal:8080',
    PROVIDER_KEY: process.env['PROVIDER_KEY'] ?? 'gannar-stack-provider-key-dev-0001',
    RUN_ID: Date.now().toString(36),
    LOAD_RATE: flag('rate', '1000'),
    LOAD_DURATION: flag('duration', '60s'),
    EVIDENCE_PREFIX: 'timeline',
  };
  const run = spawnSync(
    'docker',
    [
      'run',
      '--rm',
      '--add-host',
      'host.docker.internal:host-gateway',
      '-v',
      `${scripts}:/scripts:ro`,
      '-v',
      `${out}:/out`,
      ...Object.entries(env).flatMap(([name, value]) => ['-e', `${name}=${value}`]),
      K6_IMAGE,
      'run',
      '--quiet',
      '--out',
      'csv=/out/samples.csv',
      `/scripts/${scenario}.ts`,
    ],
    { stdio: 'inherit' },
  );
  return run.status ?? 1;
}

async function readSeconds(file: string): Promise<Map<number, Second>> {
  const seconds = new Map<number, Second>();
  let columns: string[] = [];
  for await (const line of createInterface({ input: createReadStream(file) })) {
    const cells = line.split(',');
    if (columns.length === 0) {
      columns = cells;
      continue;
    }
    const metric = cells[0] ?? '';
    const time = Number(cells[1]);
    const value = Number(cells[2]);
    let second = seconds.get(time);
    if (second === undefined) {
      second = { requests: 0, dropped: 0, vusMax: 0, vus: 0, latencies: [], blocked: 0 };
      seconds.set(time, second);
    }
    if (metric === 'dropped_iterations') second.dropped += value;
    else if (metric === 'vus_max') second.vusMax = value;
    else if (metric === 'vus') second.vus = value;
    else if (metric === 'http_req_blocked' && line.includes('endpoint=reserve')) {
      second.blocked = Math.max(second.blocked, value);
    } else if (metric === 'http_req_duration' && line.includes('endpoint=reserve')) {
      second.requests += 1;
      second.latencies.push(value);
    }
  }
  return seconds;
}

function print(seconds: ReadonlyMap<number, Second>): void {
  console.log('second  requests  dropped  vus_max  vus  p50_ms  p99_ms  max_ms  blocked_ms');
  const times = [...seconds.keys()].sort((a, b) => a - b);
  const first = times.find((time) => (seconds.get(time)?.requests ?? 0) > 100) ?? times[0] ?? 0;
  // To line the rows up with samples taken elsewhere (PostgreSQL, host).
  console.log(`second 0 is unix time ${String(first)}`);
  for (const time of times) {
    const s = seconds.get(time);
    if (s === undefined || time < first - 1) continue;
    const sorted = s.latencies.sort((a, b) => a - b);
    const at = (p: number): string =>
      (sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0).toFixed(0);
    console.log(
      [
        time - first,
        s.requests,
        s.dropped,
        s.vusMax,
        s.vus,
        at(0.5),
        at(0.99),
        at(1),
        s.blocked.toFixed(0),
      ]
        .map((cell) => String(cell).padStart(7))
        .join(' '),
    );
  }
}

async function main(): Promise<void> {
  const out = mkdtempSync(path.join(tmpdir(), 'k6-timeline-'));
  process.exitCode = runK6(out);
  print(await readSeconds(path.join(out, 'samples.csv')));
  rmSync(out, { recursive: true, force: true });
}

await main();
