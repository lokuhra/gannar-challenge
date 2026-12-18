import {
  DateTimeSchema,
  DecisionDetailSchema,
  UuidSchema,
  type DecisionDetail,
  type DecisionSummary,
} from 'contracts';
import { z } from 'zod';
import { decodeCursor, pageFrom, type Page } from '../paging';
import type {
  DecisionCursor,
  DecisionFilter,
  DecisionRow,
  DecisionsRepository,
} from './decisions.repository';

export interface DecisionQuery extends DecisionFilter {
  readonly limit: number;
  readonly cursor?: string | undefined;
}

const CursorSchema = z.strictObject({ createdAt: DateTimeSchema, decisionId: UuidSchema });

/** One decision row as the contract `DecisionSummary`. */
export function toDecisionSummary(row: DecisionRow): DecisionSummary {
  return {
    decisionId: row.decision_id,
    reserveId: row.reserve_id,
    playerId: row.player_id,
    decision: row.decision,
    reasonCodes: row.reason_codes,
    riskLevel: row.risk_level,
    currency: row.currency,
    stake: row.stake,
    potentialPayout: row.potential_payout,
    betState: row.bet_state,
    createdAt: row.created_at.toISOString(),
  };
}

const cursorOf = (row: DecisionRow): DecisionCursor => ({
  createdAt: row.created_at_us,
  decisionId: row.decision_id,
});

/** Per-bet decisions and their explanation for the back office (spec 004, spec 002 CA-7). */
export class DecisionsService {
  constructor(private readonly repository: DecisionsRepository) {}

  async list(query: DecisionQuery): Promise<Page<DecisionSummary>> {
    const cursor =
      query.cursor === undefined ? undefined : decodeCursor(CursorSchema, query.cursor);
    const rows = await this.repository.list(query, query.limit + 1, cursor);
    return pageFrom(rows, query.limit, toDecisionSummary, cursorOf);
  }

  /** The full explanation; undefined for an unknown (or malformed) id. */
  async detail(decisionId: string): Promise<DecisionDetail | undefined> {
    if (!UuidSchema.safeParse(decisionId).success) return undefined;
    const row = await this.repository.find(decisionId);
    if (!row) return undefined;
    const { explanation } = row;
    // The stored explanation is validated against the contract on its way out.
    return DecisionDetailSchema.parse({
      ...toDecisionSummary(row),
      score: row.score,
      signals: explanation.signals,
      limitChecks: explanation.limitChecks,
      ruleSetVersion: row.rule_set_version,
      requestCountForPlayer: row.request_count,
      timings: row.timings,
      selections: explanation.selections,
      balanceBefore: explanation.balanceBefore,
      balanceAfter: explanation.balanceAfter,
    });
  }
}
