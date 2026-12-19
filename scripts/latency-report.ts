// Pure part of scripts/latency-public.ts (T59): percentiles, the CA-5 verdict and the slow-request list.

export interface Sample {
  readonly route: string;
  /** UTC start of the request: what matches it with a server log line. */
  readonly at: string;
  readonly status: number;
  readonly ms: number;
  /** Time to the response headers; the rest of `ms` is the body. */
  readonly ttfbMs: number;
  readonly isNewConnection: boolean;
  /** Time until the connection (TCP and TLS) was ready; 0 on a reused connection. Part of `ttfbMs`. */
  readonly connectMs: number;
  /** Cloudflare `cf-ray` (request id and edge location); empty when the request did not cross it. */
  readonly ray: string;
  readonly serverTiming: string;
}

export const BUDGET_MS = 300;
/** The routes T59 puts the budget on; `match` and the probes are reported only. */
const BUDGET_ROUTES = ['bet', 'settle', 'wallet'] as const;
const SLOW_LISTED = 100;

export function percentile(sorted: readonly number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0;
}

/** Metric name to milliseconds, for the entries of a `Server-Timing` header that carry `dur`. */
export function parseServerTiming(header: string): Record<string, number> {
  const durations: Record<string, number> = {};
  for (const entry of header.split(',')) {
    const [name, ...params] = entry.split(';').map((part) => part.trim());
    const duration = params.find((param) => param.startsWith('dur='));
    if (!name || duration === undefined) continue;
    const value = Number(duration.slice('dur='.length));
    if (Number.isFinite(value)) durations[name] = value;
  }
  return durations;
}

function sortedBy(values: Iterable<number>): number[] {
  return [...values].sort((a, b) => a - b);
}

function quantiles(sorted: readonly number[], points: readonly number[]): string {
  return points.map((p) => percentile(sorted, p).toFixed(0)).join(' | ');
}

function routeRow(route: string, samples: readonly Sample[]): string {
  const sorted = sortedBy(samples.map((item) => item.ms));
  const slow = sorted.filter((ms) => ms >= BUDGET_MS).length;
  const fresh = samples.filter((item) => item.isNewConnection).length;
  return `| ${route} | ${String(sorted.length)} | ${quantiles(sorted, [50, 95, 99, 100])} | ${String(slow)} | ${String(fresh)} |`;
}

/**
 * New connections apart from the rest: the time to connect (client side, TLS included) against the wait for the
 * first byte once connected, so a slow handshake is not read as a slow server (T75).
 */
function connectionLines(byRoute: ReadonlyMap<string, readonly Sample[]>): string[] {
  const rows: string[] = [];
  for (const [route, samples] of byRoute) {
    const fresh = samples.filter((item) => item.isNewConnection);
    if (fresh.length === 0) continue;
    const connect = sortedBy(fresh.map((item) => item.connectMs));
    const wait = sortedBy(fresh.map((item) => item.ttfbMs - item.connectMs));
    rows.push(
      `| ${route} | ${String(fresh.length)} | ${quantiles(connect, [50, 99])} | ${quantiles(wait, [99])} |`,
    );
  }
  if (rows.length === 0) return [];
  return [
    '',
    '| route | new conn. | connect p50 ms | connect p99 ms | ttfb p99 ms, connect excluded |',
    '|---|---:|---:|---:|---:|',
    ...rows,
  ];
}

function serverTimingLines(byRoute: ReadonlyMap<string, readonly Sample[]>): string[] {
  const lines: string[] = [];
  for (const [route, samples] of byRoute) {
    const metrics = new Map<string, number[]>();
    for (const item of samples) {
      for (const [name, value] of Object.entries(parseServerTiming(item.serverTiming))) {
        metrics.set(name, [...(metrics.get(name) ?? []), value]);
      }
    }
    for (const [name, values] of metrics) {
      const sorted = sortedBy(values);
      lines.push(
        `| ${route} | ${name} | ${String(sorted.length)} | ${quantiles(sorted, [50, 99])} |`,
      );
    }
  }
  if (lines.length === 0) return [];
  return [
    '',
    '| route | server-timing | n | p50 ms | p99 ms |',
    '|---|---|---:|---:|---:|',
    ...lines,
  ];
}

function slowLines(samples: readonly Sample[]): string[] {
  const slow = samples.filter((item) => item.ms >= BUDGET_MS);
  const lines = slow.slice(0, SLOW_LISTED).map((item) => {
    const connection = item.isNewConnection ? 'new connection' : 'reused connection';
    const detail = `ttfb ${item.ttfbMs.toFixed(0)}, connect ${item.connectMs.toFixed(0)}, ${connection}, ray ${item.ray || '-'}`;
    return `${item.at} ${item.route} ${String(item.status)} ${item.ms.toFixed(0)} ms (${detail})`;
  });
  if (slow.length > SLOW_LISTED) lines.push(`... ${String(slow.length - SLOW_LISTED)} more`);
  return ['', `requests of ${String(BUDGET_MS)} ms or more: ${String(slow.length)}`, ...lines];
}

/** One verdict line per budget route, with its n, so a route that was never measured is visible as n=0 (T81). */
function verdictLines(byRoute: ReadonlyMap<string, readonly Sample[]>): string[] {
  const lines = BUDGET_ROUTES.map((route) => {
    const list = byRoute.get(route) ?? [];
    if (list.length === 0) return `CA-5 ${route}: n=0, not measured`;
    const p99 = percentile(sortedBy(list.map((item) => item.ms)), 99);
    return `CA-5 ${route}: n=${String(list.length)}, p99 ${p99.toFixed(0)} ms`;
  });
  // The answer of the Cloudflare edge without the origin: how much of a miss is the client network. Information only.
  const edge = byRoute.get('probe-edge') ?? [];
  const baseline =
    edge.length === 0
      ? 'client path (probe-edge): not measured'
      : `client path (probe-edge, n=${String(edge.length)}): p99 ${percentile(sortedBy(edge.map((item) => item.ms)), 99).toFixed(0)} ms`;
  return [...lines, baseline];
}

export function report(samples: readonly Sample[]): { lines: string[]; isWithinBudget: boolean } {
  const byRoute = new Map<string, Sample[]>();
  for (const item of samples) {
    const list = byRoute.get(item.route) ?? [];
    list.push(item);
    byRoute.set(item.route, list);
  }
  const over = BUDGET_ROUTES.filter((route) => {
    const list = byRoute.get(route);
    if (list === undefined) return true;
    return percentile(sortedBy(list.map((item) => item.ms)), 99) >= BUDGET_MS;
  });
  const lines = [
    `| route | n | p50 ms | p95 ms | p99 ms | max ms | >= ${String(BUDGET_MS)} ms | new conn. |`,
    '|---|---:|---:|---:|---:|---:|---:|---:|',
    ...[...byRoute].map(([route, list]) => routeRow(route, list)),
    ...connectionLines(byRoute),
    ...serverTimingLines(byRoute),
    ...slowLines(samples),
    '',
    ...verdictLines(byRoute),
    over.length === 0
      ? `CA-5: p99 under ${String(BUDGET_MS)} ms on ${BUDGET_ROUTES.join(', ')}`
      : `CA-5 NOT met (p99 >= ${String(BUDGET_MS)} ms or not measured): ${over.join(', ')}`,
  ];
  return { lines, isWithinBudget: over.length === 0 };
}
