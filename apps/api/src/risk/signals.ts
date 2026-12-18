import {
  SIGNAL_CODES,
  type RuleSet,
  type SignalCode,
  type SignalRule,
  type SignalValue,
} from 'contracts';
import {
  insideWindow,
  REJECT_RATIO_WINDOW,
  REQUEST_FLAG,
  type RiskCounters,
} from './risk-counters';

/** spec 002: the score is the sum of the signal points, capped at 100. */
const MAX_SCORE = 100;
/** Profit ratio precision: truncated (never rounded up past a threshold) to 6 decimals. */
const RATIO_SCALE = 1_000_000n;
/** Reported values are rounded to 4 decimals, after the points were decided on the exact value. */
const DISPLAY_DECIMALS = 10_000;

/** A signal's measured value and the sample it was measured on (compared with `minSample`). */
interface Measure {
  readonly value: number;
  readonly sample: number;
}

type Measurer = (counters: RiskCounters, rule: SignalRule, nowMs: number) => Measure;

/** Window signals have no minimum sample: the count itself is the measure. */
const NO_SAMPLE_LIMIT = Number.POSITIVE_INFINITY;

function shareOf(flags: readonly number[], flag: number): Measure {
  if (flags.length === 0) return { value: 0, sample: 0 };
  const hits = flags.filter((entry) => (entry & flag) !== 0).length;
  return { value: hits / flags.length, sample: flags.length };
}

/** (sum of payouts - sum of stakes) / sum of stakes over the settled ring, exact in bigint. */
function profitRatio(settled: RiskCounters['settled']): Measure {
  let staked = 0n;
  let paid = 0n;
  for (const [stake, payout] of settled) {
    staked += BigInt(stake);
    paid += BigInt(payout);
  }
  if (staked === 0n) return { value: 0, sample: settled.length };
  const scaled = ((paid - staked) * RATIO_SCALE) / staked;
  return { value: Number(scaled) / Number(RATIO_SCALE), sample: settled.length };
}

function countInWindow(timesMs: readonly number[], rule: SignalRule, nowMs: number): Measure {
  const value = insideWindow(timesMs, rule.windowSeconds ?? 0, nowMs).length;
  return { value, sample: NO_SAMPLE_LIMIT };
}

/** How each signal of spec 002 is measured from the counters (registry, conventions/02). */
const MEASURERS: Readonly<Record<SignalCode, Measurer>> = {
  STAKE_SPIKE: (counters) => ({
    value: counters.lastStakeRatio,
    sample: counters.lastStakeSample,
  }),
  SHARP_PROFIT: (counters) => profitRatio(counters.settled),
  LIVE_HEAVY: (counters) => shareOf(counters.recent, REQUEST_FLAG.LIVE),
  BURST_CADENCE: (counters, rule, nowMs) => countInWindow(counters.requestTimesMs, rule, nowMs),
  LIMIT_PROBING: (counters, rule, nowMs) =>
    countInWindow(counters.limitRejectionTimesMs, rule, nowMs),
  LONGSHOT_ACCA: (counters) => shareOf(counters.recent, REQUEST_FLAG.LONGSHOT),
  HIGH_REJECT_RATIO: (counters) =>
    shareOf(counters.recent.slice(-REJECT_RATIO_WINDOW), REQUEST_FLAG.REJECTED),
};

/**
 * Points of one signal: those of the highest tier whose threshold the value reaches, 0 below the
 * first tier, when disabled, or when the sample is smaller than `minSample` (spec 002 CA-4).
 */
function scoreSignal(code: SignalCode, rule: SignalRule, measure: Measure): SignalValue {
  const firstThreshold = rule.tiers[0]?.threshold ?? 0;
  const isMeasurable = rule.isEnabled && measure.sample >= (rule.minSample ?? 0);
  const reached = isMeasurable
    ? rule.tiers.filter((tier) => measure.value >= tier.threshold).at(-1)
    : undefined;
  return {
    code,
    value: Math.round(measure.value * DISPLAY_DECIMALS) / DISPLAY_DECIMALS,
    threshold: reached?.threshold ?? firstThreshold,
    points: reached?.points ?? 0,
  };
}

/** Every signal of spec 002, in contract order, with its value, threshold and points. */
export function evaluateSignals(
  counters: RiskCounters,
  rules: RuleSet,
  nowMs: number,
): SignalValue[] {
  return SIGNAL_CODES.map((code) => {
    const rule = rules.signals[code];
    return scoreSignal(code, rule, MEASURERS[code](counters, rule, nowMs));
  });
}

/** spec 002: score = min(100, sum of signal points). */
export function scoreOf(signals: readonly SignalValue[]): number {
  return Math.min(
    MAX_SCORE,
    signals.reduce((total, signal) => total + signal.points, 0),
  );
}
