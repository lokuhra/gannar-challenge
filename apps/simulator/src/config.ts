import type { DemoProfile } from 'contracts';

/** Probabilities (0..1) that a request of a bet is sent more than once, plus the resend delay. */
export interface ChaosConfig {
  /** Same request sent twice at the same instant (concurrent duplicate). */
  duplicateRate: number;
  /** Same request sent again `resendDelayMs` later, without waiting for the first answer. */
  resendAfterDelayRate: number;
  /** Same request sent again after its answer arrived. */
  resendAfterResponseRate: number;
  /** The settle reaches the API before the debit (out-of-order delivery). */
  settleBeforeDebitRate: number;
  resendDelayMs: number;
}

export interface MatchEndConfig {
  /** Results (settles) delivered inside the window. */
  results: number;
  windowMs: number;
}

export interface SimulationConfig {
  seed: number;
  /** `steady`: bets over `durationMs` at `ratePerSecond`. `match-end`: warm-up bets, then `matchEnd.results` settles in the window. */
  mode: 'steady' | 'match-end';
  ratePerSecond: number;
  durationMs: number;
  players: number;
  /** Relative weight of every profile; missing profiles get 0. */
  mix: Partial<Record<DemoProfile, number>>;
  currency: string;
  openingBalance: string;
  /** Per-bet stake cap the API enforces; the prober stakes just under it. */
  stakeCap: string;
  chaos: ChaosConfig;
  matchEnd: MatchEndConfig;
  /** Upper bound of requests in flight at once. */
  maxInFlight: number;
}

export const NO_CHAOS: ChaosConfig = {
  duplicateRate: 0,
  resendAfterDelayRate: 0,
  resendAfterResponseRate: 0,
  settleBeforeDebitRate: 0,
  resendDelayMs: 2000,
};

export const FULL_CHAOS: ChaosConfig = {
  duplicateRate: 0.25,
  resendAfterDelayRate: 0.2,
  resendAfterResponseRate: 0.25,
  settleBeforeDebitRate: 0.3,
  resendDelayMs: 2000,
};

export const DEFAULT_CONFIG: SimulationConfig = {
  seed: 1,
  mode: 'steady',
  ratePerSecond: 20,
  durationMs: 10_000,
  players: 50,
  mix: { casual: 50, high_roller: 10, sharp: 10, bot: 10, prober: 10, chaser: 10 },
  currency: 'EUR',
  openingBalance: '1000.00',
  stakeCap: '500.00',
  chaos: NO_CHAOS,
  matchEnd: { results: 20_000, windowMs: 60_000 },
  maxInFlight: 256,
};

export function withDefaults(partial: Partial<SimulationConfig>): SimulationConfig {
  return { ...DEFAULT_CONFIG, ...partial };
}
