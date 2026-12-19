import { MONEY_PATTERN, parseMoney, type LimitValue, type RuleSet } from 'contracts';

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
 * The rule set the hourly demo reset publishes (T45 self-check F1): the baseline limits with the
 * active `eventLiabilityShards` (K cannot change at runtime, so restoring the seeded K = 1 over a
 * deployed K = 8 was refused and nothing was ever restored). At K = 1 lowering the event cap is
 * allowed, so the target is the baseline as it is; at K > 1 the active event cap stays where
 * the baseline's is lower.
 */
export function baselineKeepingActive(baseline: RuleSet, active: RuleSet): RuleSet {
  const shards = active.eventLiabilityShards;
  if (shards === 1) return { ...baseline, eventLiabilityShards: 1 };
  return {
    ...baseline,
    eventLiabilityShards: shards,
    limits: {
      ...baseline.limits,
      eventLiability: keepHigherEventCap(
        baseline.limits.eventLiability,
        active.limits.eventLiability,
      ),
    },
  };
}
