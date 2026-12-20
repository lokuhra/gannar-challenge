// The per-sample CSV of k6 (`--out csv=`) grouped by second, for timeline.ts (T95) and stalls.ts (T138).

export interface Second {
  requests: number;
  dropped: number;
  vusMax: number;
  vus: number;
  latencies: number[];
  /** Longest wait for a connection (k6 http_req_blocked), in ms. */
  blocked: number;
}

export function emptyK6Seconds(): Map<number, Second> {
  return new Map<number, Second>();
}

/** Adds one data line (not the header) of the CSV; only the reserve endpoint counts for latency. */
export function addSample(seconds: Map<number, Second>, line: string): void {
  const cells = line.split(',');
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

/** The value at quantile `p` of an ascending list; 0 when it is empty. */
export function quantile(sorted: readonly number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
}
