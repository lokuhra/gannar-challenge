// Reads the error window and the recovery time of a chaos event (T17) from the witness provider's
// per-request timeline. Pure, no dependencies.

/** One request of the witness: when it was sent, whether it got a final answer, how long it took. */
export interface Sample {
  /** ms since the run started. */
  readonly atMs: number;
  /** false: 5xx, 408/429, timeout or connection error (the provider must send it again). */
  readonly ok: boolean;
  readonly latencyMs: number;
}

export interface EventWindow {
  /** When the event started (kill), ms since the run started. */
  readonly atMs: number;
  /** End of the observation: the next event or the end of the load. */
  readonly until: number;
}

export interface EventMeasure {
  readonly requests: number;
  readonly failures: number;
  readonly successRate: number;
  readonly firstFailureAt: number | null;
  readonly lastFailureAt: number | null;
  /** Last failure minus first failure: how long clients saw errors. 0 when none. */
  readonly errorWindowMs: number;
  /** Last failure minus the event start: how long until every request succeeded again. 0 when none. */
  readonly recoveryMs: number;
  /** p99 latency of the successful requests sent in the window. */
  readonly p99LatencyMs: number;
}

export function successRate(samples: readonly Sample[]): number {
  if (samples.length === 0) return 1;
  return samples.filter((s) => s.ok).length / samples.length;
}

function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] ?? 0;
}

export function measureEvent(samples: readonly Sample[], window: EventWindow): EventMeasure {
  const inside = samples.filter((s) => s.atMs >= window.atMs && s.atMs <= window.until);
  const failed = inside.filter((s) => !s.ok).map((s) => s.atMs);
  const first = failed.length === 0 ? null : Math.min(...failed);
  const last = failed.length === 0 ? null : Math.max(...failed);
  return {
    requests: inside.length,
    failures: failed.length,
    successRate: successRate(inside),
    firstFailureAt: first,
    lastFailureAt: last,
    errorWindowMs: first === null || last === null ? 0 : last - first,
    recoveryMs: last === null ? 0 : last - window.atMs,
    p99LatencyMs: percentile(
      inside.filter((s) => s.ok).map((s) => s.latencyMs),
      0.99,
    ),
  };
}

/** Failures per second of the run, for the evidence table: `[second, requests, failures]`. */
export function perSecond(samples: readonly Sample[]): [number, number, number][] {
  const buckets = new Map<number, [number, number]>();
  for (const s of samples) {
    const second = Math.floor(s.atMs / 1000);
    const bucket = buckets.get(second) ?? [0, 0];
    bucket[0] += 1;
    if (!s.ok) bucket[1] += 1;
    buckets.set(second, bucket);
  }
  return [...buckets].sort((a, b) => a[0] - b[0]).map(([second, [n, f]]) => [second, n, f]);
}
