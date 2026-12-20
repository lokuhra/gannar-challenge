import { formatMoney, parseMoney, type LimitValue, type RiskLevel, type RuleSet } from 'contracts';

/** Stored level of a player and when its score was first seen below it (cool-down start). */
export interface LevelState {
  readonly level: RiskLevel;
  readonly belowThresholdSince: Date | null;
}

/** A level change caused by the score (`player_level_history.cause`). */
export interface LevelChange {
  readonly from: RiskLevel;
  readonly to: RiskLevel;
  readonly cause: 'SCORE' | 'COOLDOWN';
}

export interface LevelTransition {
  readonly state: LevelState;
  readonly change: LevelChange | null;
}

const LEVEL_RANK: Readonly<Record<RiskLevel, number>> = { LOW: 0, MEDIUM: 1, HIGH: 2, BLOCKED: 3 };
/** Multipliers have at most 4 decimals (D109), so x10^4 makes them exact integers. */
const MULTIPLIER_SCALE = 10_000n;

/** spec 002 level table: the highest level whose score threshold is reached. */
export function levelForScore(score: number, rules: RuleSet): RiskLevel {
  const thresholds = rules.levelThresholds;
  if (score >= thresholds.BLOCKED) return 'BLOCKED';
  if (score >= thresholds.HIGH) return 'HIGH';
  if (score >= thresholds.MEDIUM) return 'MEDIUM';
  return 'LOW';
}

/**
 * spec 002 CA-5: escalation is immediate; de-escalation happens only once the score level has
 * stayed below the stored level for the whole cool-down, and then goes straight to the score
 * level. A score back at (or above) the level cancels the cool-down.
 */
export function nextLevel(
  current: LevelState,
  scoreLevel: RiskLevel,
  now: Date,
  cooldownSeconds: number,
): LevelTransition {
  const difference = LEVEL_RANK[scoreLevel] - LEVEL_RANK[current.level];
  if (difference > 0) {
    return {
      state: { level: scoreLevel, belowThresholdSince: null },
      change: { from: current.level, to: scoreLevel, cause: 'SCORE' },
    };
  }
  if (difference === 0) {
    return { state: { level: current.level, belowThresholdSince: null }, change: null };
  }
  const since = current.belowThresholdSince ?? now;
  if (now.getTime() - since.getTime() >= cooldownSeconds * 1_000) {
    return {
      state: { level: scoreLevel, belowThresholdSince: null },
      change: { from: current.level, to: scoreLevel, cause: 'COOLDOWN' },
    };
  }
  return { state: { level: current.level, belowThresholdSince: since }, change: null };
}

function multiplierOf(rules: RuleSet, level: RiskLevel): bigint {
  const multiplier = level === 'BLOCKED' ? 0 : rules.levelMultipliers[level];
  return BigInt(Math.round(multiplier * Number(MULTIPLIER_SCALE)));
}

function valueOf(limit: LimitValue, isLive: boolean): string {
  return isLive && limit.live !== undefined ? limit.live : limit.base;
}

/**
 * Hard limits after the level multiplier, keyed by reason code, rounded down exactly as
 * `wallet_reserve` does (never loosens a cap). The minimum stake and the selection count are not
 * scaled (D103). For the back office's player detail (T12).
 */
export function effectiveLimits(
  rules: RuleSet,
  level: RiskLevel,
  isLive = false,
): Record<string, string> {
  const multiplier = multiplierOf(rules, level);
  const money = (limit: LimitValue): string =>
    formatMoney((parseMoney(valueOf(limit, isLive)) * multiplier) / MULTIPLIER_SCALE);
  const { limits } = rules;
  return {
    STAKE_BELOW_MIN: valueOf(limits.minStake, isLive),
    STAKE_ABOVE_MAX: money(limits.maxStake),
    PAYOUT_ABOVE_MAX: money(limits.maxPayout),
    PLAYER_EXPOSURE_LIMIT: money(limits.playerExposure),
    EVENT_LIABILITY_LIMIT: money(limits.eventLiability),
    DAILY_LOSS_LIMIT: money(limits.dailyNetLoss),
    VELOCITY_LIMIT: (
      (BigInt(valueOf(limits.velocityPer10s, isLive)) * multiplier) /
      MULTIPLIER_SCALE
    ).toString(),
    TOO_MANY_SELECTIONS: valueOf(limits.maxSelections, isLive),
  };
}
