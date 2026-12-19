import type { Pool } from 'pg';

export const WINDOW_SECONDS = 300;
const BUCKET_SECONDS = 10;
const WORST_ROWS = 10;

export interface BucketRow {
  readonly at: Date;
  readonly total: number;
}

export interface StageRow {
  readonly stage: string;
  readonly count: number;
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
}

export interface WorstRow {
  readonly decision_id: string;
  readonly reserve_id: string;
  readonly player_id: string;
  readonly decision: 'ACCEPTED' | 'REJECTED';
  readonly reason_codes: string[];
  readonly risk_level: string;
  readonly score: number;
  readonly total_ms: number;
  readonly created_at: Date;
  readonly signals: { code: string; points: number }[];
}

/** One bucket per 10 s over the window, the last one ending at the current 10 s boundary. */
const BUCKETS_SQL = `
  SELECT b.at, count(d.decision_id)::int AS total
  FROM generate_series(
         date_bin('${String(BUCKET_SECONDS)} seconds', now(), TIMESTAMPTZ '2000-01-01') - make_interval(secs => ${String(WINDOW_SECONDS - BUCKET_SECONDS)}),
         date_bin('${String(BUCKET_SECONDS)} seconds', now(), TIMESTAMPTZ '2000-01-01'),
         interval '${String(BUCKET_SECONDS)} seconds') AS b(at)
  LEFT JOIN decisions d
    ON d.created_at >= b.at AND d.created_at < b.at + interval '${String(BUCKET_SECONDS)} seconds'
  GROUP BY b.at ORDER BY b.at`;

const STAGE_SQL = (key: string): string => `
  SELECT '${key}' AS stage, count(*)::int AS count,
         coalesce(percentile_cont(0.5) WITHIN GROUP (ORDER BY (timings ->> '${key}Ms')::float8), 0) AS p50,
         coalesce(percentile_cont(0.95) WITHIN GROUP (ORDER BY (timings ->> '${key}Ms')::float8), 0) AS p95,
         coalesce(percentile_cont(0.99) WITHIN GROUP (ORDER BY (timings ->> '${key}Ms')::float8), 0) AS p99
  FROM decisions WHERE created_at > now() - make_interval(secs => ${String(WINDOW_SECONDS)})`;

const SPLIT_SQL = `
  SELECT decision::text AS decision, count(*)::int AS total
  FROM decisions WHERE created_at > now() - make_interval(secs => ${String(WINDOW_SECONDS)}) GROUP BY decision`;

const REASONS_SQL = `
  SELECT code::text AS code, count(*)::int AS total
  FROM decisions, unnest(reason_codes) AS code
  WHERE created_at > now() - make_interval(secs => ${String(WINDOW_SECONDS)}) GROUP BY code`;

const WORST_SQL = `
  SELECT decision_id, reserve_id, player_id, decision::text AS decision, reason_codes::text[] AS reason_codes,
         risk_level::text AS risk_level, score, (timings ->> 'totalMs')::float8 AS total_ms, created_at,
         coalesce(explanation -> 'signals', '[]'::jsonb) AS signals
  FROM decisions WHERE created_at > now() - make_interval(secs => ${String(WINDOW_SECONDS)})
  ORDER BY total_ms DESC, created_at DESC LIMIT ${String(WORST_ROWS)}`;

/** Reads of the decision log for the live operations view (T64). Read-only, no money path. */
export class OperationsRepository {
  constructor(private readonly pool: Pool) {}

  async buckets(): Promise<BucketRow[]> {
    return (await this.pool.query<BucketRow>(BUCKETS_SQL)).rows;
  }

  async stages(): Promise<StageRow[]> {
    const rows: StageRow[] = [];
    for (const key of ['parse', 'risk', 'db', 'total']) {
      const { rows: one } = await this.pool.query<StageRow>(STAGE_SQL(key));
      if (one[0]) rows.push(one[0]);
    }
    return rows;
  }

  async split(): Promise<Record<string, number>> {
    const { rows } = await this.pool.query<{ decision: string; total: number }>(SPLIT_SQL);
    return Object.fromEntries(rows.map((row) => [row.decision, row.total]));
  }

  async reasons(): Promise<Record<string, number>> {
    const { rows } = await this.pool.query<{ code: string; total: number }>(REASONS_SQL);
    return Object.fromEntries(rows.map((row) => [row.code, row.total]));
  }

  async worst(): Promise<WorstRow[]> {
    return (await this.pool.query<WorstRow>(WORST_SQL)).rows;
  }
}
