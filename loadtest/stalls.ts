// T138: runs one k6 scenario and samples, every second and on the clock of the Docker VM, what could
// explain a latency stall (PostgreSQL waits, locks, checkpoints, autovacuum, hold expiry, pool
// queues, CPU, memory and pressure per container); it ends with a report of the slow seconds and
// what differs in them. It only reads, with one exception: it runs
// `CREATE EXTENSION IF NOT EXISTS pg_stat_statements` in the measured database (stalls/samplers.ts).
// No setting, threshold or durability option is changed.
// Usage (stack of infra/dev up; host Node, no dependencies, conventions/09):
//   node loadtest/stalls.ts <scenario> [--rate 1000] [--duration 120s] [--slow-ms 300]
//     [--warmup 5] [--project gannar-stack] [--script-dir dir] [--keep dir]
import { spawn } from 'node:child_process';
import { createReadStream, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { analyse, type K6Row } from './stalls/correlate.ts';
import { addSample, emptyK6Seconds, quantile } from './stalls/k6-csv.ts';
import { toRates, type LogEvent } from './stalls/parse.ts';
import { renderReport } from './stalls/report.ts';
import { scaleVm, serverLog, startSamplers, type Collected } from './stalls/samplers.ts';
import { K6_IMAGE } from './k6/src/report.ts';

function flag(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? (process.argv[at + 1] ?? fallback) : fallback;
}

/** k6 in its container, writing every sample to `out`/samples.csv; resolves with its exit code. */
function runK6(scenario: string, out: string): Promise<number> {
  const scripts = path.resolve(flag('script-dir', path.join(import.meta.dirname, 'k6', 'src')));
  const env: Record<string, string> = {
    API_URL: 'http://host.docker.internal:8080',
    PROVIDER_KEY: process.env['PROVIDER_KEY'] ?? 'gannar-stack-provider-key-dev-0001',
    RUN_ID: Date.now().toString(36),
    LOAD_RATE: flag('rate', '1000'),
    LOAD_DURATION: flag('duration', '120s'),
    EVIDENCE_PREFIX: 'stalls',
  };
  const args = [
    ...['run', '--rm', '--name', `gannar-stalls-k6-${String(process.pid)}`],
    ...['--add-host', 'host.docker.internal:host-gateway'],
    ...['-v', `${scripts}:/scripts:ro`, '-v', `${out}:/out`],
    ...Object.entries(env).flatMap(([name, value]) => ['-e', `${name}=${value}`]),
    ...[K6_IMAGE, 'run', '--quiet', '--out', 'csv=/out/samples.csv', `/scripts/${scenario}.ts`],
  ];
  return new Promise((resolve) => {
    spawn('docker', args, { stdio: 'inherit' }).on('close', (code) => {
      resolve(code ?? 1);
    });
  });
}

async function readK6(file: string): Promise<K6Row[]> {
  const seconds = emptyK6Seconds();
  let isHeader = true;
  for await (const line of createInterface({ input: createReadStream(file) })) {
    if (!isHeader) addSample(seconds, line);
    isHeader = false;
  }
  return [...seconds.entries()].map(([t, second]) => {
    const sorted = second.latencies.sort((a, b) => a - b);
    return {
      t,
      requests: second.requests,
      dropped: second.dropped,
      p50: quantile(sorted, 0.5),
      p99: quantile(sorted, 0.99),
      max: quantile(sorted, 1),
      vus: second.vus,
    };
  });
}

function report(k6: readonly K6Row[], collected: Collected, events: LogEvent[]): string {
  const sources = {
    pg: toRates(collected.pg),
    vm: scaleVm(toRates(collected.vm)),
    ...Object.fromEntries(
      Object.entries(collected.api).map(([name, samples]) => [name, toRates(samples)]),
    ),
  };
  const notes = collected.pg.flatMap((sample) =>
    (sample.notes ?? []).map((text) => ({ t: sample.t, text })),
  );
  const options = {
    slowMs: Number(flag('slow-ms', '300')),
    warmupSeconds: Number(flag('warmup', '5')),
  };
  return renderReport(analyse({ k6, sources, events, notes, options }));
}

const sleep = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

async function main(): Promise<void> {
  const scenario = process.argv[2] ?? 'reserve-1000rps';
  const project = flag('project', 'gannar-stack');
  const out = mkdtempSync(path.join(tmpdir(), 'k6-stalls-'));
  const postgres = `${project}-postgres-1`;
  const stop = startSamplers({
    postgres,
    replicas: [1, 2, 3].map((n) => ({
      name: `api-${String(n)}`,
      url: `http://127.0.0.1:${String(3000 + n)}/metrics`,
    })),
  });
  const started = Date.now() / 1000;
  let collected: Collected;
  try {
    // A few samples of the idle stack first, so the first second of load has a rate.
    await sleep(3000);
    process.exitCode = await runK6(scenario, out);
    await sleep(2000);
  } finally {
    collected = stop();
  }
  const k6 = await readK6(path.join(out, 'samples.csv'));
  console.log(report(k6, collected, serverLog(postgres, started)));
  const keep = flag('keep', '');
  if (keep !== '') {
    mkdirSync(keep, { recursive: true });
    writeFileSync(path.join(keep, 'samples.json'), JSON.stringify({ k6, ...collected }));
  }
  rmSync(out, { recursive: true, force: true });
}

await main();
