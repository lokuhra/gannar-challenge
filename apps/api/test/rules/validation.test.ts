import type { RuleSet } from 'contracts';
import { describe, expect, it } from 'vitest';
import { validateRuleSet } from '../../src/rules/rule-set-validation';
import { ruleSetV1, ruleSetWith } from './rule-set-fixtures';

/** Paths of the issues of an invalid set (fails the test if the set is valid). */
function issuePaths(input: unknown, base?: RuleSet): string[] {
  const result = validateRuleSet(input, base);
  if (result.isValid) throw new Error('expected the rule set to be rejected');
  return result.issues.map((issue) => issue.path);
}

function expectValid(input: unknown, base?: RuleSet): void {
  const result = validateRuleSet(input, base);
  expect(result.isValid ? [] : result.issues).toEqual([]);
}

describe('rule set validation (spec 002 "Runtime editing", CA-6 invalid sets rejected)', () => {
  it('accepts the v1 defaults', () => {
    expectValid(ruleSetV1(), ruleSetV1());
  });

  it('rejects unknown fields and missing sections with their paths', () => {
    const withExtra = {
      ...ruleSetV1(),
      limits: { ...ruleSetV1().limits, maxBonus: { base: '1.00' } },
    };
    expect(issuePaths(withExtra)).toContain('rules.limits.maxBonus');
    const missing: Partial<RuleSet> = ruleSetV1();
    delete missing.holdTtlSeconds;
    expect(issuePaths(missing)).toContain('rules.holdTtlSeconds');
  });
});

describe('rule set validation: limits', () => {
  it.each([
    ['maxStake', '500'],
    ['maxPayout', '-1.00'],
    ['playerExposure', '1e6'],
    ['eventLiability', '2,000,000.00'],
    ['dailyNetLoss', '25000'],
  ] as const)('rejects %s with a non-Money value %s', (name, value) => {
    const rules = ruleSetWith((r) => {
      r.limits[name] = { base: value };
    });
    expect(issuePaths(rules)).toContain(`rules.limits.${name}.base`);
  });

  it('rejects counts that are not positive integers and selection caps above the contract', () => {
    expect(issuePaths(ruleSetWith((r) => (r.limits.velocityPer10s = { base: '2.5' })))).toContain(
      'rules.limits.velocityPer10s.base',
    );
    expect(issuePaths(ruleSetWith((r) => (r.limits.velocityPer10s = { base: '0' })))).toContain(
      'rules.limits.velocityPer10s.base',
    );
    expect(issuePaths(ruleSetWith((r) => (r.limits.maxSelections = { base: '51' })))).toContain(
      'rules.limits.maxSelections.base',
    );
    expectValid(ruleSetWith((r) => (r.limits.maxSelections = { base: '50' })));
  });

  it('rejects odds that are not contract Odds and a min not below the max', () => {
    expect(issuePaths(ruleSetWith((r) => (r.limits.minOdds = { base: '0.50' })))).toContain(
      'rules.limits.minOdds.base',
    );
    expect(issuePaths(ruleSetWith((r) => (r.limits.minOdds = { base: '1000.00' })))).toContain(
      'rules.limits.minOdds.base',
    );
  });

  it('rejects a zero minimum stake and a minimum above the maximum', () => {
    expect(issuePaths(ruleSetWith((r) => (r.limits.minStake = { base: '0.00' })))).toContain(
      'rules.limits.minStake.base',
    );
    expect(issuePaths(ruleSetWith((r) => (r.limits.minStake = { base: '600.00' })))).toContain(
      'rules.limits.minStake.base',
    );
    expectValid(ruleSetWith((r) => (r.limits.minStake = { base: '250.00' })));
  });

  it('rejects a live value looser than its base (live never relaxes a limit)', () => {
    expect(
      issuePaths(ruleSetWith((r) => (r.limits.maxStake = { base: '500.00', live: '500.01' }))),
    ).toContain('rules.limits.maxStake.live');
    expect(
      issuePaths(ruleSetWith((r) => (r.limits.minStake = { base: '0.10', live: '0.05' }))),
    ).toContain('rules.limits.minStake.live');
    expectValid(ruleSetWith((r) => (r.limits.maxStake = { base: '500.00', live: '500.00' })));
  });
});

describe('rule set validation: levels', () => {
  it('requires LOW >= MEDIUM >= HIGH multipliers, LOW above zero, within 0..1, 4 decimals', () => {
    const multipliers = (LOW: number, MEDIUM: number, HIGH: number): RuleSet =>
      ruleSetWith((r) => (r.levelMultipliers = { LOW, MEDIUM, HIGH }));
    expect(issuePaths(multipliers(0.5, 0.6, 0.2))).toEqual(['rules.levelMultipliers.MEDIUM']);
    expect(issuePaths(multipliers(1, 0.5, 0.51))).toEqual(['rules.levelMultipliers.HIGH']);
    expect(issuePaths(multipliers(0, 0, 0))).toContain('rules.levelMultipliers.LOW');
    expect(issuePaths(multipliers(1.5, 0.5, 0.2))).toContain('rules.levelMultipliers.LOW');
    expect(issuePaths(multipliers(1, 0.1 + 0.2, 0.2))).toEqual(['rules.levelMultipliers.MEDIUM']);
    expectValid(multipliers(0.8, 0.8, 0.8));
    expectValid(multipliers(1, 0.3333, 0));
  });

  it('requires strictly ordered level thresholds MEDIUM < HIGH < BLOCKED', () => {
    const thresholds = (MEDIUM: number, HIGH: number, BLOCKED: number): RuleSet =>
      ruleSetWith((r) => (r.levelThresholds = { MEDIUM, HIGH, BLOCKED }));
    expect(issuePaths(thresholds(50, 50, 75))).toEqual(['rules.levelThresholds.HIGH']);
    expect(issuePaths(thresholds(25, 80, 75))).toEqual(['rules.levelThresholds.BLOCKED']);
    expect(issuePaths(thresholds(25, 50, 102))).toContain('rules.levelThresholds.BLOCKED');
    expectValid(thresholds(1, 2, 101));
  });
});

describe('rule set validation: signals, timings and transitions', () => {
  it('requires signal tiers with ascending thresholds and non-decreasing points', () => {
    const tiers = (list: { threshold: number; points: number }[]): RuleSet =>
      ruleSetWith((r) => (r.signals.STAKE_SPIKE.tiers = list));
    expect(
      issuePaths(
        tiers([
          { threshold: 10, points: 20 },
          { threshold: 5, points: 35 },
        ]),
      ),
    ).toEqual(['rules.signals.STAKE_SPIKE.tiers.1.threshold']);
    expect(
      issuePaths(
        tiers([
          { threshold: 5, points: 35 },
          { threshold: 10, points: 20 },
        ]),
      ),
    ).toEqual(['rules.signals.STAKE_SPIKE.tiers.1.points']);
    expect(issuePaths(tiers([{ threshold: 0, points: 20 }]))).toEqual([
      'rules.signals.STAKE_SPIKE.tiers.0.threshold',
    ]);
  });

  it('caps share signals at 1 and requires the window or sample size each signal needs', () => {
    expect(
      issuePaths(
        ruleSetWith((r) => (r.signals.LIVE_HEAVY.tiers = [{ threshold: 1.2, points: 10 }])),
      ),
    ).toEqual(['rules.signals.LIVE_HEAVY.tiers.0.threshold']);
    expect(issuePaths(ruleSetWith((r) => delete r.signals.BURST_CADENCE.windowSeconds))).toEqual([
      'rules.signals.BURST_CADENCE.windowSeconds',
    ]);
    expect(issuePaths(ruleSetWith((r) => delete r.signals.STAKE_SPIKE.minSample))).toEqual([
      'rules.signals.STAKE_SPIKE.minSample',
    ]);
  });

  it('bounds the hold TTL and the de-escalation cool-down', () => {
    expect(issuePaths(ruleSetWith((r) => (r.holdTtlSeconds = 3601)))).toEqual([
      'rules.holdTtlSeconds',
    ]);
    expect(issuePaths(ruleSetWith((r) => (r.deEscalationCooldownSeconds = 86_401)))).toEqual([
      'rules.deEscalationCooldownSeconds',
    ]);
  });

  it('rejects changing the event-liability shard count at runtime (CA-3 sum of shards <= cap)', () => {
    const resharded = ruleSetWith((r) => (r.eventLiabilityShards = 4));
    expect(issuePaths(resharded, ruleSetV1())).toEqual(['rules.eventLiabilityShards']);
  });

  it('reports every problem of a set at once', () => {
    const rules = ruleSetWith((r) => {
      r.levelMultipliers.MEDIUM = 1;
      r.levelMultipliers.LOW = 0.5;
      r.holdTtlSeconds = 3601;
    });
    expect(issuePaths(rules).sort()).toEqual(
      ['rules.holdTtlSeconds', 'rules.levelMultipliers.MEDIUM'].sort(),
    );
  });
});

// T40a item 4 (D122): with K > 1 a shard filled under the old cap keeps up to floor(old / K)
// while the others fill to floor(new / K), so the sum could pass the lowered cap (CA-3).
describe('lowering the event-liability cap with K > 1 shards', () => {
  const sharded = (cap: string, live?: string): RuleSet =>
    ruleSetWith((r) => {
      r.eventLiabilityShards = 4;
      r.limits.eventLiability = live === undefined ? { base: cap } : { base: cap, live };
    });

  it('is refused for the base cap', () => {
    expect(issuePaths(sharded('1000000.00'), sharded('2000000.00'))).toEqual([
      'rules.limits.eventLiability.base',
    ]);
  });

  it('is refused for the live cap (a new or lower live value)', () => {
    expect(issuePaths(sharded('2000000.00', '1500000.00'), sharded('2000000.00'))).toEqual([
      'rules.limits.eventLiability.live',
    ]);
    expect(
      issuePaths(sharded('2000000.00', '1000000.00'), sharded('2000000.00', '1500000.00')),
    ).toEqual(['rules.limits.eventLiability.live']);
  });

  it('allows raising or keeping the cap', () => {
    expectValid(sharded('3000000.00'), sharded('2000000.00'));
    expectValid(
      ruleSetWith((r) => {
        r.eventLiabilityShards = 4;
        r.limits.maxStake = { base: '400.00', live: '250.00' };
      }),
      sharded('2000000.00'),
    );
  });

  it('stays allowed with K = 1 (one row per event, the next bet sees the new cap)', () => {
    expectValid(
      ruleSetWith((r) => (r.limits.eventLiability = { base: '1000000.00' })),
      ruleSetV1(),
    );
  });
});
