import { describe, expect, it } from 'vitest';
import { diffRuleSets } from '../../src/rules/rule-set-diff';
import { ruleSetV1, ruleSetWith } from './rule-set-fixtures';

describe('rule set diff for the audit trail (spec 002: rule_audit stores the diff)', () => {
  it('is empty for identical sets', () => {
    expect(diffRuleSets(ruleSetV1(), ruleSetV1())).toEqual([]);
  });

  it('lists each changed leaf with its path, before and after, in path order', () => {
    const after = ruleSetWith((r) => {
      r.limits.maxStake = { base: '400.00', live: '200.00' };
      r.levelMultipliers.HIGH = 0.1;
    });
    expect(diffRuleSets(ruleSetV1(), after)).toEqual([
      { path: 'levelMultipliers.HIGH', before: 0.2, after: 0.1 },
      { path: 'limits.maxStake.base', before: '500.00', after: '400.00' },
      { path: 'limits.maxStake.live', before: '250.00', after: '200.00' },
    ]);
  });

  it('records added and removed optional values with null on the missing side', () => {
    const added = ruleSetWith((r) => (r.limits.maxPayout = { base: '50000.00', live: '20000.00' }));
    expect(diffRuleSets(ruleSetV1(), added)).toEqual([
      { path: 'limits.maxPayout.live', before: null, after: '20000.00' },
    ]);
    expect(diffRuleSets(added, ruleSetV1())).toEqual([
      { path: 'limits.maxPayout.live', before: '20000.00', after: null },
    ]);
  });

  it('treats a tier list as one value', () => {
    const after = ruleSetWith(
      (r) => (r.signals.LIVE_HEAVY.tiers = [{ threshold: 0.7, points: 15 }]),
    );
    expect(diffRuleSets(ruleSetV1(), after)).toEqual([
      {
        path: 'signals.LIVE_HEAVY.tiers',
        before: [{ threshold: 0.8, points: 10 }],
        after: [{ threshold: 0.7, points: 15 }],
      },
    ]);
  });
});
