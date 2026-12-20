// The live samplers of stalls.ts (T138): PostgreSQL (psql \watch), the Docker VM (/proc and cgroups,
// read from one container) and the API replicas (/metrics). Read only; no dependencies.
import { execFile, spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { parseMetrics, parsePgLine, parsePgLogLine, parseVmBlock } from './parse.ts';
import type { LogEvent, RawSample, Sample, Values } from './parse.ts';

const run = promisify(execFile);
const APP_NAME = 'gannar-stalls';
const EVERY_MS = 1000;
const NAMES_EVERY_MS = 3000;

export interface Targets {
  postgres: string;
  /** `name=url` of each replica's /metrics. */
  replicas: readonly { name: string; url: string }[];
}

export interface Collected {
  pg: RawSample[];
  vm: RawSample[];
  api: Record<string, RawSample[]>;
}

function docker(args: readonly string[]): string {
  const result = spawnSync('docker', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`docker ${args.join(' ')}: ${result.stderr}`);
  return `${result.stdout}${result.stderr}`;
}

const psql = (container: string): string[] => [
  'exec',
  '-i',
  '-e',
  `PGAPPNAME=${APP_NAME}`,
  container,
  'psql',
  '-U',
  'gannar',
  '-d',
  'gannar',
  '-qAtX',
  '-v',
  'ON_ERROR_STOP=1',
];

function samplePostgres(container: string, into: RawSample[]): () => void {
  docker([...psql(container), '-c', 'CREATE EXTENSION IF NOT EXISTS pg_stat_statements']);
  const child = spawn('docker', psql(container), { stdio: 'pipe' });
  // What psql says while the run goes on; ending its session at the end is not worth showing.
  let isStopping = false;
  child.stderr.on('data', (chunk: Buffer) => {
    if (!isStopping) process.stderr.write(chunk);
  });
  createInterface({ input: child.stdout }).on('line', (line) => {
    const sample = parsePgLine(line);
    if (sample !== undefined) into.push(sample);
  });
  const query = readFileSync(path.join(import.meta.dirname, 'pg-sample.sql'), 'utf8');
  child.stdin.write(`${query.trim()}\n\\watch 1\n`);
  return () => {
    isStopping = true;
    docker([
      ...psql(container),
      '-c',
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
        WHERE application_name = '${APP_NAME}' AND pid <> pg_backend_pid()`,
    ]);
    child.stdin.end();
  };
}

/** Wakes at each whole second; a late wake-up shows as a gap between samples. */
const VM_SCRIPT = `
while true; do
  echo "@t $(date +%s.%N)"
  for f in /proc/stat /proc/meminfo /proc/pressure/cpu /proc/pressure/io /proc/pressure/memory \\
           /cg/docker/*/cpu.stat /cg/docker/*/memory.current /cg/docker/*/cpu.pressure \\
           /cg/docker/*/io.pressure /cg/docker/*/memory.pressure; do
    [ -r "$f" ] && { echo "@f $f"; cat "$f"; }
  done 2>/dev/null
  echo "@end"
  sleep "$(printf '0.%09d' $((1000000000 - 10#$(date +%N))))"
done`;

/** Names of the running containers by id, refreshed so that containers started later are seen. */
function containerNames(names: Map<string, string>): () => void {
  const read = async (): Promise<void> => {
    const { stdout } = await run('docker', ['ps', '--no-trunc', '--format', '{{.ID}} {{.Names}}']);
    for (const line of stdout.trim().split('\n')) {
      const [id = '', name = ''] = line.split(' ');
      // The tool's own containers carry a process id, dropped so reports compare across runs.
      names.set(id, name.replace(/^(gannar-stalls-\w+)-\d+$/, '$1'));
    }
  };
  void read();
  const timer = setInterval(() => void read().catch(() => undefined), NAMES_EVERY_MS);
  return () => {
    clearInterval(timer);
  };
}

function sampleVm(image: string, into: RawSample[], onClock: (offset: number) => void): () => void {
  const name = `${APP_NAME}-vm-${String(process.pid)}`;
  const names = new Map<string, string>();
  const stopNames = containerNames(names);
  const child = spawn(
    'docker',
    [
      ...['run', '--rm', '--name', name, '--network', 'none', '--pid=host', '--cgroupns=host'],
      ...['-v', '/sys/fs/cgroup:/cg:ro', '--entrypoint', 'bash', image, '-c', VM_SCRIPT],
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  let block: string[] = [];
  createInterface({ input: child.stdout }).on('line', (line) => {
    if (line !== '@end') {
      block.push(line);
      return;
    }
    const sample = parseVmBlock(block.join('\n'), names);
    block = [];
    if (sample === undefined) return;
    onClock(sample.t - Date.now() / 1000);
    into.push(sample);
  });
  return () => {
    stopNames();
    spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
  };
}

/** Host clock here; `collect` moves these samples to the VM clock afterwards. */
function sampleApi(name: string, url: string, into: RawSample[]): () => void {
  let isBusy = false;
  const read = async (): Promise<void> => {
    if (isBusy) return;
    isBusy = true;
    const started = Date.now();
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
      const { gauges, counters } = parseMetrics(await response.text(), name);
      // How long the replica took to answer: its event loop, or the network, being held up.
      gauges[`${name}.scrape_ms`] = Date.now() - started;
      into.push({ t: started / 1000, gauges, counters });
    } catch {
      // No sample: the gap shows in `gap_s` of the next one.
    } finally {
      isBusy = false;
    }
  };
  const timer = setInterval(() => void read(), EVERY_MS);
  return () => {
    clearInterval(timer);
  };
}

const median = (list: readonly number[]): number =>
  [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;

/** Starts every sampler; the returned function stops them and hands back what they read. */
export function startSamplers(targets: Targets): () => Collected {
  const collected: Collected = { pg: [], vm: [], api: {} };
  const offsets: number[] = [];
  // The PostgreSQL image is already there and has bash and GNU date.
  const image = docker(['inspect', targets.postgres, '--format', '{{.Image}}']).trim();
  const stops = [
    samplePostgres(targets.postgres, collected.pg),
    sampleVm(image, collected.vm, (offset) => offsets.push(offset)),
    ...targets.replicas.map(({ name, url }) => sampleApi(name, url, (collected.api[name] = []))),
  ];
  return () => {
    for (const stop of stops) stop();
    const offset = median(offsets);
    for (const samples of Object.values(collected.api)) {
      for (const sample of samples) sample.t += offset;
    }
    return collected;
  };
}

/** VM figures as the report reads them: pressure in % of time, CPU in % of the VM and in cores. */
export function scaleVm(samples: readonly Sample[]): Sample[] {
  return samples.map(({ t, values }) => {
    const out: Values = {};
    const cpuTotal = values['vm.cpu.total'] ?? 0;
    for (const [key, value] of Object.entries(values)) {
      if (key.includes('.psi.') || key.endsWith('.throttled_usec')) {
        out[key.replace('.throttled_usec', '.throttled_pct')] = value / 10_000;
      } else if (key.endsWith('.cpu_usec')) {
        out[key.replace('.cpu_usec', '.cpu_cores')] = value / 1_000_000;
      } else if (key.startsWith('vm.cpu.')) {
        if (key !== 'vm.cpu.total' && cpuTotal > 0) out[`${key}_pct`] = (100 * value) / cpuTotal;
      } else {
        out[key] = value;
      }
    }
    return { t, values: out };
  });
}

/** Checkpoints, autovacuum and lock messages the server logged since `since` (unix seconds). */
export function serverLog(container: string, since: number): LogEvent[] {
  const text = docker(['logs', '--timestamps', '--since', String(Math.floor(since)), container]);
  return text
    .split('\n')
    .map(parsePgLogLine)
    .filter((event) => event !== undefined);
}
