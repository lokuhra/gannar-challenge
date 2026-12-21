import type { LimitCheck, ReasonCode, ReserveResponse } from 'contracts';
import type { Pool } from 'pg';

/** Input of the `wallet_reserve` PL/pgSQL function (money as integer-cent decimal strings). */
export interface ReserveCommand {
  readonly reserveId: string;
  readonly playerId: string;
  readonly currency: string;
  readonly stakeMinor: string;
  readonly potentialPayoutMinor: string;
  readonly isLive: boolean;
  readonly eventIds: readonly string[];
  readonly selections: readonly unknown[];
  readonly payloadHash: string;
  readonly ruleSetVersion: number;
  readonly precheckReasons: readonly ReasonCode[];
  readonly precheckLimitChecks: readonly LimitCheck[];
  /** When the API priced the demo events: a later instance at decision time is ODDS_CHANGED (T47c). */
  readonly pricedAt?: string;
  readonly timings: { readonly parseMs: number; readonly riskMs: number };
}

/** What `wallet_reserve` answers: a fresh decision, a replay of the stored one, or a conflict. */
export type ReserveResult =
  | { readonly kind: 'DECIDED' | 'REPLAY'; readonly response: ReserveResponse }
  | { readonly kind: 'CONFLICT' };

/** SQL access for reserve: one round trip to the function that owns the atomic part (D007). */
export class ReserveRepository {
  /** A pool, or one client of it when the caller owns the transaction (warm-up). */
  constructor(private readonly pool: Pick<Pool, 'query'>) {}

  async reserve(command: ReserveCommand): Promise<ReserveResult> {
    const { rows } = await this.pool.query<{ result: ReserveResult }>(
      'SELECT wallet_reserve($1::jsonb) AS result',
      [JSON.stringify(command)],
    );
    const result = rows[0]?.result;
    if (!result) throw new Error('wallet_reserve returned no row');
    return result;
  }
}
