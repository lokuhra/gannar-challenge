import {
  MONEY_PATTERN,
  ODDS_PATTERN,
  parseMoney,
  parseOdds,
  type LimitValue,
  type RuleSet,
} from 'contracts';
import { LIVE_ODDS_POLICY_FLOOR } from './live-floor';

/** The higher of two money strings (an unparseable one loses), keeping the original text. */
function higher(first: string, second: string): string {
  if (!MONEY_PATTERN.test(first)) return second;
  if (!MONEY_PATTERN.test(second)) return first;
  return parseMoney(second) > parseMoney(first) ? second : first;
}

/**
 * With K > 1 the event-liability cap cannot be lowered at runtime (D122), so the reset keeps each
 * applied cap (base, and live as `live ?? base`) that is above the baseline's. `live` is written
 * only when it differs from `base`, as the baseline writes it.
 */
function keepHigherEventCap(baseline: LimitValue, active: LimitValue): LimitValue {
  const base = higher(baseline.base, active.base);
  const live = higher(baseline.live ?? baseline.base, active.live ?? active.base);
  return live === base ? { base } : { base, live };
}

/**
 * The live odds floor is published by an ops script (`live-min-odds.sql`, D182), not by the
 * baseline, so the reset keeps it: `max(baseline, min(active, LIVE_ODDS_POLICY_FLOOR))`, each
 * read as `live ?? base`. A higher active value is an operator edit and is undone like any other;
 * a value under the policy floor is raised only by that script. An active value that is not an
 * odds string gives the baseline, so it cannot abort the rest of the reset (T164d).
 */
function keepPolicyLiveFloor(baseline: LimitValue, active: LimitValue): LimitValue {
  const activeLive = active.live ?? active.base;
  if (!ODDS_PATTERN.test(activeLive)) return baseline;
  const capped =
    parseOdds(activeLive) > parseOdds(LIVE_ODDS_POLICY_FLOOR) ? LIVE_ODDS_POLICY_FLOOR : activeLive;
  return parseOdds(capped) > parseOdds(baseline.live ?? baseline.base)
    ? { base: baseline.base, live: capped }
    : baseline;
}

/**
 * The rule set the hourly demo reset publishes (T45 self-check F1): the baseline limits with the
 * active `eventLiabilityShards` (K cannot change at runtime, so restoring the seeded K = 1 over a
 * deployed K = 8 was refused and nothing was ever restored). At K = 1 lowering the event cap is
 * allowed, so the target is the baseline as it is; at K > 1 the active event cap stays where
 * the baseline's is lower.
 */
export function baselineKeepingActive(baseline: RuleSet, active: RuleSet): RuleSet {
  const shards = active.eventLiabilityShards;
  const minOdds = keepPolicyLiveFloor(baseline.limits.minOdds, active.limits.minOdds);
  if (shards === 1) {
    return { ...baseline, eventLiabilityShards: 1, limits: { ...baseline.limits, minOdds } };
  }
  return {
    ...baseline,
    eventLiabilityShards: shards,
    limits: {
      ...baseline.limits,
      minOdds,
      eventLiability: keepHigherEventCap(
        baseline.limits.eventLiability,
        active.limits.eventLiability,
      ),
    },
  };
}
