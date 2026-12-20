import type { RuleSet } from 'contracts';
import type { RuleActor } from '../../src/rules/rules.service';

/** Rule set v1 exactly as seeded by the migration (spec 002 defaults). */
export function ruleSetV1(): RuleSet {
  return {
    limits: {
      minStake: { base: '0.10' },
      maxStake: { base: '500.00', live: '250.00' },
      maxPayout: { base: '50000.00' },
      playerExposure: { base: '100000.00' },
      eventLiability: { base: '2000000.00' },
      velocityPer10s: { base: '20' },
      maxSelections: { base: '10' },
      minOdds: { base: '1.01' },
      maxOdds: { base: '1000.00' },
      // Not in the seeded document: the default the contract fills in (D171).
      dailyNetLoss: { base: '25000.00' },
    },
    levelMultipliers: { LOW: 1, MEDIUM: 0.5, HIGH: 0.2 },
    levelThresholds: { MEDIUM: 25, HIGH: 50, BLOCKED: 75 },
    signals: {
      STAKE_SPIKE: {
        isEnabled: true,
        minSample: 5,
        tiers: [
          { threshold: 5, points: 20 },
          { threshold: 10, points: 35 },
        ],
      },
      SHARP_PROFIT: {
        isEnabled: true,
        minSample: 20,
        tiers: [
          { threshold: 0.5, points: 25 },
          { threshold: 1.0, points: 40 },
        ],
      },
      LIVE_HEAVY: { isEnabled: true, minSample: 10, tiers: [{ threshold: 0.8, points: 10 }] },
      BURST_CADENCE: {
        isEnabled: true,
        windowSeconds: 10,
        tiers: [
          { threshold: 10, points: 15 },
          { threshold: 20, points: 30 },
        ],
      },
      LIMIT_PROBING: { isEnabled: true, windowSeconds: 300, tiers: [{ threshold: 3, points: 20 }] },
      LONGSHOT_ACCA: { isEnabled: true, minSample: 10, tiers: [{ threshold: 0.5, points: 10 }] },
      HIGH_REJECT_RATIO: {
        isEnabled: true,
        minSample: 10,
        tiers: [{ threshold: 0.5, points: 10 }],
      },
    },
    deEscalationCooldownSeconds: 900,
    eventLiabilityShards: 1,
    holdTtlSeconds: 120,
  };
}

/** v1 with `change` applied to a deep copy. */
export function ruleSetWith(change: (rules: RuleSet) => void): RuleSet {
  const rules = structuredClone(ruleSetV1());
  change(rules);
  return rules;
}

export const OPERATOR: RuleActor = { username: 'operator', role: 'operator' };
export const VIEWER: RuleActor = { username: 'viewer', role: 'viewer' };

const POLL_STEP_MS = 20;

/** Polls `condition` until it holds or `timeoutMs` passes; returns the elapsed milliseconds. */
export async function waitFor(
  condition: () => boolean | Promise<boolean>,
  timeoutMs: number,
): Promise<number> {
  const startedAt = Date.now();
  while (!(await condition())) {
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error(`condition not met within ${timeoutMs.toString()} ms`);
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_STEP_MS));
  }
  return Date.now() - startedAt;
}
