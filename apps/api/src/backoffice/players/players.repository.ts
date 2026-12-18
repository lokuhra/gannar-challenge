import type { PlayerSort, RiskLevel } from 'contracts';
import type { Pool } from 'pg';
import { DECISION_SUMMARY_COLUMNS, type DecisionRow } from '../decisions/decisions.repository';

/** Keyset position in "highest sort value first" order; ties broken by player id. */
export interface PlayerCursor {
  readonly sortValue: string;
  readonly playerId: string;
}

export interface PlayerFilter {
  readonly level?: RiskLevel | undefined;
  readonly isRisky?: boolean | undefined;
  readonly search?: string | undefined;
  readonly sort: PlayerSort;
}

export interface PlayerRow {
  readonly player_id: string;
  readonly display_name: string;
  readonly currency: string;
  readonly balance: string;
  readonly held: string;
  readonly exposure: string;
  readonly score: number;
  readonly level: RiskLevel;
  readonly is_overridden: boolean;
  readonly signals: unknown;
  readonly requests: number;
  readonly accepted: number;
  readonly rejected: number;
  readonly last_activity: Date | null;
  readonly sort_value: string;
}

export interface PlayerOverrideRow {
  readonly override_level: RiskLevel | null;
  readonly override_reason: string | null;
  readonly override_by: string | null;
  readonly override_at: Date | null;
}

export interface TopupRow {
  readonly amount: string;
  readonly balance_after: string;
  readonly created_at: Date;
}

export interface LevelHistoryRow {
  readonly level: RiskLevel;
  readonly score: number;
  readonly changed_at: Date;
}

/**
 * One row per player with a wallet: effective level (override first, LOW without a risk row),
 * stored score and signals, decision counts and the value the list is sorted by. Decision counts
 * are one grouped scan of `decisions`; fine at back-office scale (D112).
 */
const PLAYERS_CTE = `
  WITH stats AS (
    SELECT player_id, count(*)::int AS requests,
           count(*) FILTER (WHERE decision = 'ACCEPTED')::int AS accepted,
           count(*) FILTER (WHERE decision = 'REJECTED')::int AS rejected,
           max(created_at) AS last_activity
    FROM decisions WHERE ($1::text IS NULL OR player_id = $1) GROUP BY player_id
  ), players_view AS (
    SELECT p.player_id, p.display_name, w.currency, w.balance::text AS balance, w.held::text AS held,
           w.exposure::text AS exposure, coalesce(r.score, 0)::int AS score,
           coalesce(r.override_level, r.level, 'LOW'::risk_level) AS level,
           r.override_level IS NOT NULL AS is_overridden, coalesce(r.signals, '[]'::jsonb) AS signals,
           coalesce(s.requests, 0) AS requests, coalesce(s.accepted, 0) AS accepted,
           coalesce(s.rejected, 0) AS rejected, s.last_activity,
           CASE $2::text
             WHEN 'score' THEN coalesce(r.score, 0)::bigint
             WHEN 'requests' THEN coalesce(s.requests, 0)::bigint
             WHEN 'exposure' THEN w.exposure
             ELSE coalesce((extract(epoch FROM s.last_activity) * 1000000)::bigint, -1)
           END AS sort_value
    FROM players p
    JOIN wallets w ON w.player_id = p.player_id
    LEFT JOIN player_risk r ON r.player_id = p.player_id
    LEFT JOIN stats s ON s.player_id = p.player_id
    WHERE ($1::text IS NULL OR p.player_id = $1)
  )`;

const SELECT_COLUMNS = `player_id, display_name, currency, balance, held, exposure, score, level,
  is_overridden, signals, requests, accepted, rejected, last_activity, sort_value::text AS sort_value`;

const LIST_SQL = `${PLAYERS_CTE}
  SELECT ${SELECT_COLUMNS} FROM players_view
  WHERE ($3::risk_level IS NULL OR level = $3)
    AND ($4::boolean IS NULL OR (level <> 'LOW') = $4)
    AND ($5::text IS NULL OR player_id ILIKE $5 OR display_name ILIKE $5)
    AND ($6::bigint IS NULL OR (sort_value, player_id) < ($6::bigint, $7::text))
  ORDER BY sort_value DESC, player_id DESC
  LIMIT $8`;

const DETAIL_SQL = `${PLAYERS_CTE} SELECT ${SELECT_COLUMNS} FROM players_view`;

const OVERRIDE_SQL = `
  SELECT override_level, override_reason, override_by, override_at FROM player_risk WHERE player_id = $1`;

const HISTORY_SQL = `
  SELECT to_level AS level, score, created_at AS changed_at FROM player_level_history
  WHERE player_id = $1 ORDER BY created_at DESC, entry_id DESC LIMIT $2`;

const TOPUPS_SQL = `
  SELECT l.balance_delta::text AS amount,
         (w.opening_balance + (SELECT sum(x.balance_delta) FROM ledger x
           WHERE x.player_id = l.player_id AND x.entry_id <= l.entry_id))::text AS balance_after,
         l.created_at
  FROM ledger l JOIN wallets w USING (player_id)
  WHERE l.player_id = $1 AND l.topup_id IS NOT NULL ORDER BY l.entry_id DESC LIMIT $2`;

const RECENT_DECISIONS_SQL = `
  SELECT ${DECISION_SUMMARY_COLUMNS}
  FROM decisions d LEFT JOIN bets b ON b.reserve_id = d.reserve_id
  WHERE d.player_id = $1 ORDER BY d.created_at DESC, d.decision_id DESC LIMIT $2`;

/** `ILIKE` pattern that matches `search` literally anywhere (`%`, `_` and `\` escaped). */
function containsPattern(search: string): string {
  return `%${search.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}

/** Reads behind the back-office players table and player detail (spec 004). */
export class PlayersRepository {
  constructor(private readonly pool: Pool) {}

  async list(filter: PlayerFilter, limit: number, cursor?: PlayerCursor): Promise<PlayerRow[]> {
    const { rows } = await this.pool.query<PlayerRow>(LIST_SQL, [
      null,
      filter.sort,
      filter.level ?? null,
      filter.isRisky ?? null,
      filter.search === undefined ? null : containsPattern(filter.search),
      cursor?.sortValue ?? null,
      cursor?.playerId ?? null,
      limit,
    ]);
    return rows;
  }

  async find(playerId: string): Promise<PlayerRow | undefined> {
    const { rows } = await this.pool.query<PlayerRow>(DETAIL_SQL, [playerId, 'score']);
    return rows[0];
  }

  async findOverride(playerId: string): Promise<PlayerOverrideRow | undefined> {
    const { rows } = await this.pool.query<PlayerOverrideRow>(OVERRIDE_SQL, [playerId]);
    return rows[0];
  }

  async levelHistory(playerId: string, limit: number): Promise<LevelHistoryRow[]> {
    const { rows } = await this.pool.query<LevelHistoryRow>(HISTORY_SQL, [playerId, limit]);
    return rows;
  }

  async topups(playerId: string, limit: number): Promise<TopupRow[]> {
    const { rows } = await this.pool.query<TopupRow>(TOPUPS_SQL, [playerId, limit]);
    return rows;
  }

  async recentDecisions(playerId: string, limit: number): Promise<DecisionRow[]> {
    const { rows } = await this.pool.query<DecisionRow>(RECENT_DECISIONS_SQL, [playerId, limit]);
    return rows;
  }
}
