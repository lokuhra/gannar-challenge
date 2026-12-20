// Parsing of what the stall samplers print (T138). Every sample carries the clock of the Docker VM
// (k6, PostgreSQL and /proc share it), in unix seconds.

export type Values = Record<string, number>;

/** One reading: `gauges` are levels, `counters` only grow and are read as per-second rates. */
export interface RawSample {
  t: number;
  gauges: Values;
  counters: Values;
  /** Free text kept for the report, such as the statements blocking others. */
  notes?: string[];
}

export interface Sample {
  t: number;
  values: Values;
}

export interface LogEvent {
  t: number;
  text: string;
}

function numbers(input: unknown): Values {
  const out: Values = {};
  if (typeof input !== 'object' || input === null) return out;
  for (const [key, value] of Object.entries(input)) {
    const read = Number(value);
    if (value !== null && Number.isFinite(read)) out[key] = read;
  }
  return out;
}

/** One line of the psql `\watch` output: a JSON object; titles and blank lines are ignored. */
export function parsePgLine(line: string): RawSample | undefined {
  if (!line.startsWith('{')) return undefined;
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return undefined;
  }
  const blockers = Array.isArray(data['blockers']) ? data['blockers'].map(String) : [];
  return {
    t: Number(data['t']),
    gauges: numbers(data['gauges']),
    counters: numbers(data['counters']),
    notes: blockers,
  };
}

const PRESSURE_LINE = /^(some|full) .*total=(\d+)/;
const CGROUP_FILE = /\/docker\/([^/]+)\/([^/]+)$/;

function readPressure(into: Values, prefix: string, line: string): void {
  const match = PRESSURE_LINE.exec(line);
  if (match?.[1] !== undefined) into[`${prefix}.${match[1]}`] = Number(match[2]);
}

function readProcLine(sample: RawSample, file: string, line: string): void {
  const [key = '', ...rest] = line.trim().split(/\s+/);
  if (file.startsWith('/proc/pressure/')) {
    readPressure(sample.counters, `vm.psi.${file.slice('/proc/pressure/'.length)}`, line);
  } else if (file === '/proc/stat' && key === 'cpu') {
    // user nice system idle iowait irq softirq steal (jiffies); idle and iowait are not work.
    const jiffies = rest.slice(0, 8).map(Number);
    const total = jiffies.reduce((sum, value) => sum + value, 0);
    sample.counters['vm.cpu.total'] = total;
    sample.counters['vm.cpu.busy'] = total - (jiffies[3] ?? 0) - (jiffies[4] ?? 0);
    sample.counters['vm.cpu.iowait'] = jiffies[4] ?? 0;
    sample.counters['vm.cpu.steal'] = jiffies[7] ?? 0;
  } else if (file === '/proc/stat' && (key === 'procs_running' || key === 'procs_blocked')) {
    sample.gauges[`vm.${key}`] = Number(rest[0]);
  } else if (file === '/proc/meminfo') {
    const names: Record<string, string> = {
      'MemAvailable:': 'vm.mem_available_mb',
      'Dirty:': 'vm.dirty_mb',
      'Writeback:': 'vm.writeback_mb',
    };
    const name = names[key];
    if (name !== undefined) sample.gauges[name] = Number(rest[0]) / 1024;
  }
}

function readCgroupLine(sample: RawSample, name: string, file: string, line: string): void {
  const [key = '', value] = line.trim().split(/\s+/);
  const prefix = `ct.${name}`;
  if (file === 'cpu.stat') {
    if (key === 'usage_usec') sample.counters[`${prefix}.cpu_usec`] = Number(value);
    if (key === 'throttled_usec') sample.counters[`${prefix}.throttled_usec`] = Number(value);
  } else if (file === 'memory.current') {
    sample.gauges[`${prefix}.mem_mb`] = Number(key) / 1024 / 1024;
  } else if (file.endsWith('.pressure')) {
    readPressure(sample.counters, `${prefix}.psi.${file.slice(0, -'.pressure'.length)}`, line);
  }
}

function readFileLine(
  sample: RawSample,
  names: ReadonlyMap<string, string>,
  ...[file, line]: [string, string]
): void {
  const cgroup = CGROUP_FILE.exec(file);
  if (cgroup === null) {
    readProcLine(sample, file, line);
    return;
  }
  const name = names.get(cgroup[1] ?? '');
  if (name !== undefined) readCgroupLine(sample, name, cgroup[2] ?? '', line);
}

/**
 * One block of the VM sampler: `@t <epoch>`, then `@f <path>` followed by the file. Cgroups of
 * containers that are not in `names` (not started by the time `docker ps` was read) are left out.
 */
export function parseVmBlock(
  block: string,
  names: ReadonlyMap<string, string>,
): RawSample | undefined {
  const sample: RawSample = { t: 0, gauges: {}, counters: {} };
  let file = '';
  for (const line of block.split('\n')) {
    if (line.startsWith('@t ')) sample.t = Number(line.slice(3));
    else if (line.startsWith('@f ')) file = line.slice(3).trim();
    else readFileLine(sample, names, file, line);
  }
  return sample.t > 0 ? sample : undefined;
}

const METRIC_LINE = /^(\w+)(?:\{(.*)\})?\s+([0-9.eE+-]+)$/;

/** The figures of one replica's `/metrics`; HTTP totals are summed over routes and statuses. */
export function parseMetrics(
  text: string,
  replica: string,
): Pick<RawSample, 'gauges' | 'counters'> {
  const gauges: Values = {};
  const counters: Values = {};
  const add = (into: Values, key: string, value: number): void => {
    into[`${replica}.${key}`] = (into[`${replica}.${key}`] ?? 0) + value;
  };
  for (const line of text.split('\n')) {
    const match = METRIC_LINE.exec(line.trim());
    if (match === null) continue;
    const [, name = '', labels = '', raw = ''] = match;
    const value = Number(raw);
    const state = /state="(\w+)"/.exec(labels)?.[1] ?? 'unknown';
    if (name === 'gannar_db_pool_connections') add(gauges, `pool.${state}`, value);
    else if (name === 'gannar_http_in_flight_requests') add(gauges, 'in_flight', value);
    else if (name === 'gannar_requests_shed_total') add(counters, 'shed', value);
    else if (name === 'gannar_http_request_duration_seconds_count') {
      add(counters, 'http.count', value);
    } else if (name === 'gannar_http_request_duration_seconds_sum') {
      add(counters, 'http.seconds', value);
    }
  }
  return { gauges, counters };
}

const LOGGED = /checkpoint|automatic (vacuum|analyze)|still waiting|deadlock|could not|too long/i;

/** A line of `docker logs --timestamps`, kept when it is about something that can stall commits. */
export function parsePgLogLine(line: string): LogEvent | undefined {
  const space = line.indexOf(' ');
  const t = Date.parse(line.slice(0, space)) / 1000;
  const message = line.slice(space + 1);
  if (!Number.isFinite(t) || !LOGGED.test(message)) return undefined;
  const severity = /\b(LOG|WARNING|ERROR|FATAL|PANIC):.*/.exec(message);
  return { t, text: (severity?.[0] ?? message).trim() };
}

/**
 * Counters as per-second rates against the previous sample, next to the gauges, plus `gap_s`, the
 * time since that sample: a sampler that could not run for a while is itself a sign of a stall.
 */
export function toRates(samples: readonly RawSample[]): Sample[] {
  return samples.slice(1).map((sample, index) => {
    const previous = samples[index];
    const seconds = sample.t - (previous?.t ?? sample.t);
    const values: Values = { ...sample.gauges, gap_s: Math.round(seconds * 100) / 100 };
    for (const [key, value] of Object.entries(sample.counters)) {
      const before = previous?.counters[key];
      if (before !== undefined && value >= before && seconds > 0) {
        values[key] = (value - before) / seconds;
      }
    }
    return { t: sample.t, values };
  });
}
