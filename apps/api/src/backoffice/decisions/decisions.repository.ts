import type { BetState, Decision, ReasonCode, RiskLevel } from 'contracts';
import type { Pool } from 'pg';
import { MICROSECOND_TIMESTAMP } from '../paging';

/** Keyset position in "newest first" order. */
export interface DecisionCursor {
  readonly createdAt: string;
  readonly decisionId: string;
}

export interface DecisionFilter {
  readonly playerId?: string | undefined;
  readonly reserveId?: string | undefined;
  readonly decision?: Decision | undefined;
  readonly reasonCode?: ReasonCode | undefined;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
}

export interface DecisionRow {
  readonly decision_id: string;
  readonly reserve_id: string;
  readonly player_id: string;
  readonly decision: Decision;
  readonly reason_codes: ReasonCode[];
  readonly risk_level: RiskLevel;
  readonly currency: string;
  readonly stake: string;
  readonly potential_payout: string;
  readonly bet_state: BetState | null;
  readonly created_at: Date;
  readonly created_at_us: string;
}

export interface DecisionDetailRow extends DecisionRow {
  readonly score: number;
  readonly rule_set_version: number;
  readonly request_count: number;
  readonly timings: unknown;
  readonly explanation: Record<string, unknown>;
}

/** Summary columns; a rejected reserve has no bet, so its state is null. */
export const DECISION_SUMMARY_COLUMNS = `
  d.decision_id, d.reserve_id, d.player_id, d.decision, d.reason_codes::text[] AS reason_codes,
  d.risk_level, d.explanation ->> 'currency' AS currency, d.explanation ->> 'stake' AS stake, d.explanation ->> 'potentialPayout' AS potential_payout,
  b.state AS bet_state, d.created_at,
  to_char(d.created_at AT TIME ZONE 'UTC', ${MICROSECOND_TIMESTAMP}) AS created_at_us`;

const LIST_SQL = `
  SELECT ${DECISION_SUMMARY_COLUMNS}
  FROM decisions d LEFT JOIN bets b ON b.reserve_id = d.reserve_id
  WHERE ($1::text IS NULL OR d.player_id = $1)
    AND ($2::text IS NULL OR d.reserve_id = $2)
    AND ($3::decision_outcome IS NULL OR d.decision = $3)
    AND ($4::reason_code IS NULL OR $4 = ANY (d.reason_codes))
    AND ($5::timestamptz IS NULL OR d.created_at >= $5)
    AND ($6::timestamptz IS NULL OR d.created_at < $6)
    AND ($7::timestamptz IS NULL OR (d.created_at, d.decision_id) < ($7::timestamptz, $8::uuid))
  ORDER BY d.created_at DESC, d.decision_id DESC
  LIMIT $9`;

const DETAIL_SQL = `
  SELECT ${DECISION_SUMMARY_COLUMNS}, d.score, d.rule_set_version, d.request_count, d.timings, d.explanation
  FROM decisions d LEFT JOIN bets b ON b.reserve_id = d.reserve_id
  WHERE d.decision_id = $1`;

const NEWER_SQL = `
  SELECT ${DECISION_SUMMARY_COLUMNS}
  FROM decisions d LEFT JOIN bets b ON b.reserve_id = d.reserve_id
  WHERE (d.created_at, d.decision_id) > ($1::timestamptz, $2::uuid)
  ORDER BY d.created_at DESC, d.decision_id DESC
  LIMIT $3`;

const NEWEST_SQL = `
  SELECT to_char(created_at AT TIME ZONE 'UTC', ${MICROSECOND_TIMESTAMP}) AS created_at_us, decision_id
  FROM decisions ORDER BY created_at DESC, decision_id DESC LIMIT 1`;

/** Reads of the append-only `decisions` table (spec 002 "Decision explanation"). */
export class DecisionsRepository {
  constructor(private readonly pool: Pool) {}

  /** Newest first after `cursor`; uses `decisions_created_idx` / `decisions_player_created_idx`. */
  async list(
    filter: DecisionFilter,
    limit: number,
    cursor?: DecisionCursor,
  ): Promise<DecisionRow[]> {
    const { rows } = await this.pool.query<DecisionRow>(LIST_SQL, [
      filter.playerId ?? null,
      filter.reserveId ?? null,
      filter.decision ?? null,
      filter.reasonCode ?? null,
      filter.from ?? null,
      filter.to ?? null,
      cursor?.createdAt ?? null,
      cursor?.decisionId ?? null,
      limit,
    ]);
    return rows;
  }

  /** The newest `limit` decisions after `after`, newest first (the stream's sampling). */
  async listNewerThan(after: DecisionCursor, limit: number): Promise<DecisionRow[]> {
    const { rows } = await this.pool.query<DecisionRow>(NEWER_SQL, [
      after.createdAt,
      after.decisionId,
      limit,
    ]);
    return rows;
  }

  /** Position of the newest decision, or undefined when there is none yet. */
  async newestCursor(): Promise<DecisionCursor | undefined> {
    const { rows } = await this.pool.query<{ created_at_us: string; decision_id: string }>(
      NEWEST_SQL,
    );
    const row = rows[0];
    return row ? { createdAt: row.created_at_us, decisionId: row.decision_id } : undefined;
  }

  async find(decisionId: string): Promise<DecisionDetailRow | undefined> {
    const { rows } = await this.pool.query<DecisionDetailRow>(DETAIL_SQL, [decisionId]);
    return rows[0];
  }
}
