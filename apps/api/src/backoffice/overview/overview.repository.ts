import type { Pool } from 'pg';
import { INSTANCE_APPLICATION_PREFIX } from '../../database/database.service';

export interface OverviewRow {
  readonly last_10s: number;
  readonly accepted: number;
  readonly rejected: number;
  readonly rejections: Record<string, number>;
  readonly p99_ms: number;
  readonly levels: Record<string, number>;
  readonly dead_letters: number;
  readonly active_version: number;
  readonly instances: number;
}

/**
 * Live figures in one statement (one snapshot). Decisions of the last minute come from
 * `decisions_created_idx`; p99 is over the stored per-decision `timings.totalMs` (the request
 * path's own stage timings) until `/metrics` exists. API instances are the distinct pools
 * connected to this database: each replica tags its connections (`application_name`), and the pg
 * pool closes idle connections after 10 s, so an instance that stopped working drops out (D112).
 */
const OVERVIEW_SQL = `
  WITH recent AS (
    SELECT decision, reason_codes, timings, created_at FROM decisions
    WHERE created_at > now() - interval '60 seconds'
  )
  SELECT
    (SELECT count(*) FROM recent WHERE created_at > now() - interval '10 seconds')::int AS last_10s,
    (SELECT count(*) FROM recent WHERE decision = 'ACCEPTED')::int AS accepted,
    (SELECT count(*) FROM recent WHERE decision = 'REJECTED')::int AS rejected,
    (SELECT coalesce(jsonb_object_agg(code, total), '{}'::jsonb) FROM (
       SELECT code::text AS code, count(*)::int AS total FROM recent, unnest(reason_codes) AS code GROUP BY code
     ) AS by_reason) AS rejections,
    (SELECT coalesce(percentile_cont(0.99) WITHIN GROUP (ORDER BY (timings ->> 'totalMs')::float8), 0)
     FROM recent) AS p99_ms,
    (SELECT coalesce(jsonb_object_agg(level, total), '{}'::jsonb) FROM (
       SELECT coalesce(r.override_level, r.level, 'LOW'::risk_level)::text AS level, count(*)::int AS total
       FROM players p LEFT JOIN player_risk r ON r.player_id = p.player_id GROUP BY 1
     ) AS by_level) AS levels,
    (SELECT count(*) FROM dead_letters)::int AS dead_letters,
    (SELECT version FROM active_rule_set) AS active_version,
    (SELECT count(DISTINCT application_name) FROM pg_stat_activity
     WHERE datname = current_database() AND application_name LIKE $1)::int AS instances`;

/** Aggregates for the back-office overview (spec 004). */
export class OverviewRepository {
  constructor(private readonly pool: Pool) {}

  async read(): Promise<OverviewRow> {
    const { rows } = await this.pool.query<OverviewRow>(OVERVIEW_SQL, [
      `${INSTANCE_APPLICATION_PREFIX}%`,
    ]);
    const row = rows[0];
    if (!row) throw new Error('overview query returned no row');
    return row;
  }
}
