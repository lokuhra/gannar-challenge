export interface Summary {
  requests: number;
  accepted: number;
  rejected: number;
  rejectedByReason: Record<string, number>;
  replays: number;
  /** Non-2xx answers and network failures, keyed by `status:code`. */
  errors: Record<string, number>;
  latencyMs: { p50: number; p95: number; p99: number; max: number };
  durationMs: number;
}

/** Nearest-rank percentile (q in 0..100); 0 for an empty list. */
export function percentile(values: readonly number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((q / 100) * sorted.length));
  return sorted[Math.min(rank, sorted.length) - 1] ?? 0;
}

export interface ObservedResponse {
  status: number;
  body: unknown;
  latencyMs: number;
}

function field(body: unknown, key: string): unknown {
  return typeof body === 'object' && body !== null
    ? (body as Record<string, unknown>)[key]
    : undefined;
}

/** Collects every wallet request the run sends and builds the final summary. */
export class StatsCollector {
  private requests = 0;
  private accepted = 0;
  private rejected = 0;
  private replays = 0;
  private readonly rejectedByReason: Record<string, number> = {};
  private readonly errors: Record<string, number> = {};
  private readonly latencies: number[] = [];

  get sent(): number {
    return this.requests;
  }

  record(observed: ObservedResponse): void {
    this.requests += 1;
    this.latencies.push(observed.latencyMs);
    if (observed.status < 200 || observed.status >= 300) {
      const reported = field(observed.body, 'code');
      const code =
        observed.status === 0 ? 'NETWORK' : typeof reported === 'string' ? reported : 'UNKNOWN';
      const key = `${String(observed.status)}:${code}`;
      this.errors[key] = (this.errors[key] ?? 0) + 1;
      return;
    }
    const replay =
      field(observed.body, 'idempotentReplay') === true ||
      field(observed.body, 'outcome') === 'ALREADY_APPLIED';
    if (replay) {
      this.replays += 1;
      return;
    }
    this.recordDecision(observed.body);
  }

  private recordDecision(body: unknown): void {
    const decision = field(body, 'decision');
    if (decision === 'ACCEPTED') this.accepted += 1;
    if (decision !== 'REJECTED') return;
    this.rejected += 1;
    const reasons = field(body, 'reasonCodes');
    for (const reason of Array.isArray(reasons) ? (reasons as unknown[]) : []) {
      const key = String(reason);
      this.rejectedByReason[key] = (this.rejectedByReason[key] ?? 0) + 1;
    }
  }

  summary(durationMs: number): Summary {
    return {
      requests: this.requests,
      accepted: this.accepted,
      rejected: this.rejected,
      rejectedByReason: { ...this.rejectedByReason },
      replays: this.replays,
      errors: { ...this.errors },
      latencyMs: {
        p50: percentile(this.latencies, 50),
        p95: percentile(this.latencies, 95),
        p99: percentile(this.latencies, 99),
        max: this.latencies.length === 0 ? 0 : Math.max(...this.latencies),
      },
      durationMs,
    };
  }
}
