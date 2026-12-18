import { ODDS_SCALE, type ReasonCode, type RuleSet, type SettleResult } from 'contracts';
import { z } from 'zod';

/**
 * Rolling counters of one player (`player_risk.counters`), from which every signal of spec 002 is
 * computed without scanning history. Bounded: rings of the last N requests/settlements and the
 * timestamps inside the signal windows (D111).
 */
export interface RiskCounters {
  /** Reserve requests seen so far (STAKE_SPIKE history size). */
  readonly stakeSample: number;
  /** EWMA of the requested stake, integer cents (a statistic, never a money movement). */
  readonly stakeEwmaMinor: number;
  /** Stake of the latest request divided by the EWMA before it (0 without history). */
  readonly lastStakeRatio: number;
  /** Requests in the history when the latest request arrived. */
  readonly lastStakeSample: number;
  /** Flags of the last {@link RECENT_REQUESTS} requests, oldest first (see `REQUEST_FLAG`). */
  readonly recent: readonly number[];
  /** `[stakeMinor, payoutMinor]` of the last {@link SETTLED_WINDOW} WON/LOST settlements. */
  readonly settled: readonly (readonly [string, string])[];
  /** Epoch ms of the requests inside the BURST_CADENCE window. */
  readonly requestTimesMs: readonly number[];
  /** Epoch ms of the limit rejections inside the LIMIT_PROBING window. */
  readonly limitRejectionTimesMs: readonly number[];
}

/** spec 002: LIVE_HEAVY and LONGSHOT_ACCA look at the last 50 bets. */
export const RECENT_REQUESTS = 50;
/** spec 002: HIGH_REJECT_RATIO looks at the last 20 requests. */
export const REJECT_RATIO_WINDOW = 20;
/** spec 002: SHARP_PROFIT looks at the last 50 settled bets. */
export const SETTLED_WINDOW = 50;
/** Weight of the newest stake in the EWMA: memory of about 10 bets (D111). */
export const STAKE_EWMA_ALPHA = 0.1;
/** spec 002 LONGSHOT_ACCA: combined odds >= 50. */
const LONGSHOT_COMBINED_ODDS = 50n;
/** Hard bound on any timestamp list, whatever the window (keeps the row small under a flood). */
const MAX_TIMESTAMPS = 200;

export const REQUEST_FLAG = { LIVE: 1, LONGSHOT: 2, REJECTED: 4 } as const;

/**
 * Rejections that hit a cap the player can push against (spec 002 LIMIT_PROBING). Not included:
 * funds, data integrity (odds, payout, currency, duplicates) and PLAYER_BLOCKED, which is a
 * consequence of the level and would feed it back (D111).
 */
const LIMIT_REASONS: ReadonlySet<ReasonCode> = new Set([
  'STAKE_BELOW_MIN',
  'STAKE_ABOVE_MAX',
  'PAYOUT_ABOVE_MAX',
  'PLAYER_EXPOSURE_LIMIT',
  'EVENT_LIABILITY_LIMIT',
  'VELOCITY_LIMIT',
  'TOO_MANY_SELECTIONS',
]);

export const EMPTY_COUNTERS: RiskCounters = {
  stakeSample: 0,
  stakeEwmaMinor: 0,
  lastStakeRatio: 0,
  lastStakeSample: 0,
  recent: [],
  settled: [],
  requestTimesMs: [],
  limitRejectionTimesMs: [],
};

const CENTS_PATTERN = /^[0-9]{1,20}$/;
const count = z.int().min(0);

const CountersSchema = z.object({
  stakeSample: count.default(0),
  stakeEwmaMinor: count.default(0),
  lastStakeRatio: z.number().min(0).default(0),
  lastStakeSample: count.default(0),
  recent: z.array(count).max(RECENT_REQUESTS).default([]),
  settled: z
    .array(z.tuple([z.string().regex(CENTS_PATTERN), z.string().regex(CENTS_PATTERN)]))
    .max(SETTLED_WINDOW)
    .default([]),
  requestTimesMs: z.array(count).max(MAX_TIMESTAMPS).default([]),
  limitRejectionTimesMs: z.array(count).max(MAX_TIMESTAMPS).default([]),
});

/** Reads stored counters (boundary validation); an empty `{}` row is the empty history. */
export function parseCounters(raw: unknown): RiskCounters {
  return CountersSchema.parse(raw ?? {});
}

/** What a decided reserve tells the risk engine. */
export interface ReserveObservation {
  readonly stakeMinor: bigint;
  /** Odds of every selection, scaled by `ODDS_SCALE` (hundredths). */
  readonly oddsScaled: readonly bigint[];
  readonly isLive: boolean;
  /** Empty when accepted. */
  readonly reasonCodes: readonly ReasonCode[];
  readonly atMs: number;
}

/** What a settlement tells the risk engine. */
export interface SettlementObservation {
  readonly stakeMinor: bigint;
  readonly payoutMinor: bigint;
  readonly result: SettleResult;
}

/** Combined odds >= 50, exactly: product(odds_scaled) >= 50 x SCALE^n (no rounding). */
export function isLongshot(oddsScaled: readonly bigint[]): boolean {
  const product = oddsScaled.reduce((total, odds) => total * odds, 1n);
  return product >= LONGSHOT_COMBINED_ODDS * ODDS_SCALE ** BigInt(oddsScaled.length);
}

function lastOf<T>(values: readonly T[], size: number): T[] {
  return values.slice(Math.max(0, values.length - size));
}

/** Timestamps still inside `windowSeconds` before `nowMs` (exclusive bound), newest kept. */
export function insideWindow(
  timesMs: readonly number[],
  windowSeconds: number,
  nowMs: number,
): number[] {
  return lastOf(
    timesMs.filter((at) => at > nowMs - windowSeconds * 1_000),
    MAX_TIMESTAMPS,
  );
}

function requestFlags(observation: ReserveObservation): number {
  const isRejected =
    observation.reasonCodes.length > 0 && !observation.reasonCodes.includes('PLAYER_BLOCKED');
  return (
    (observation.isLive ? REQUEST_FLAG.LIVE : 0) |
    (isLongshot(observation.oddsScaled) ? REQUEST_FLAG.LONGSHOT : 0) |
    (isRejected ? REQUEST_FLAG.REJECTED : 0)
  );
}

function nextStakeStats(
  counters: RiskCounters,
  stakeMinor: bigint,
): Pick<RiskCounters, 'stakeSample' | 'stakeEwmaMinor' | 'lastStakeRatio' | 'lastStakeSample'> {
  const stake = Number(stakeMinor);
  const hasHistory = counters.stakeSample > 0 && counters.stakeEwmaMinor > 0;
  const ewma = hasHistory
    ? Math.round((1 - STAKE_EWMA_ALPHA) * counters.stakeEwmaMinor + STAKE_EWMA_ALPHA * stake)
    : stake;
  return {
    stakeSample: counters.stakeSample + 1,
    stakeEwmaMinor: ewma,
    lastStakeRatio: hasHistory ? stake / counters.stakeEwmaMinor : 0,
    lastStakeSample: counters.stakeSample,
  };
}

/**
 * Adds one decided reserve (accepted or rejected) to the counters. Window lists are pruned with
 * the windows of the active rule set.
 */
export function recordReserve(
  counters: RiskCounters,
  observation: ReserveObservation,
  rules: RuleSet,
): RiskCounters {
  const { atMs } = observation;
  const isLimitRejection = observation.reasonCodes.some((code) => LIMIT_REASONS.has(code));
  const burstWindow = rules.signals.BURST_CADENCE.windowSeconds ?? 0;
  const probingWindow = rules.signals.LIMIT_PROBING.windowSeconds ?? 0;
  return {
    ...counters,
    ...nextStakeStats(counters, observation.stakeMinor),
    recent: lastOf([...counters.recent, requestFlags(observation)], RECENT_REQUESTS),
    requestTimesMs: insideWindow([...counters.requestTimesMs, atMs], burstWindow, atMs),
    limitRejectionTimesMs: insideWindow(
      isLimitRejection ? [...counters.limitRejectionTimesMs, atMs] : counters.limitRejectionTimesMs,
      probingWindow,
      atMs,
    ),
  };
}

/** Adds one settlement; VOID bets are neither won nor lost and do not count (D111). */
export function recordSettlement(
  counters: RiskCounters,
  settlement: SettlementObservation,
): RiskCounters {
  if (settlement.result === 'VOID') return counters;
  const entry = [settlement.stakeMinor.toString(), settlement.payoutMinor.toString()] as const;
  return { ...counters, settled: lastOf([...counters.settled, entry], SETTLED_WINDOW) };
}
