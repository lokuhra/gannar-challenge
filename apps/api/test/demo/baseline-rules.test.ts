import type { RuleSet } from 'contracts';
import { describe, expect, it } from 'vitest';
import { baselineKeepingActive } from '../../src/demo/baseline-rules';
import { validateRuleSet } from '../../src/rules/rule-set-validation';
import { ruleSetV1 } from '../rules/rule-set-fixtures';

// T45 self-check F1: the demo reset republished version 1 (K = 1) over a deployed K = 8, and the
// rule validation refuses any change of K, so the baseline was never restored. The target is the
// baseline limits with the active K, and with the active event cap when lowering it is refused.
function active(shards: number, overrides: Partial<RuleSet['limits']> = {}): RuleSet {
  const rules = ruleSetV1();
  return {
    ...rules,
    eventLiabilityShards: shards,
    limits: { ...rules.limits, ...overrides },
  };
}

describe('baselineKeepingActive', () => {
  it('at K = 1 is the baseline itself, even with a lower active event cap', () => {
    const tampered = active(1, { eventLiability: { base: '10.00' } });
    const target = baselineKeepingActive(ruleSetV1(), tampered);
    expect(target).toEqual(ruleSetV1());
    expect(validateRuleSet(target, tampered).isValid).toBe(true);
  });

  it('at K = 8 keeps K and restores every other limit', () => {
    const tampered = active(8, {
      maxStake: { base: '0.20', live: '0.20' },
      velocityPer10s: { base: '1' },
    });
    const target = baselineKeepingActive(ruleSetV1(), tampered);
    expect(target).toEqual({ ...ruleSetV1(), eventLiabilityShards: 8 });
    expect(validateRuleSet(target, tampered).isValid).toBe(true);
  });

  it('at K = 8 keeps a raised event cap, because lowering it is refused', () => {
    const tampered = active(8, { eventLiability: { base: '9000000.00', live: '8000000.00' } });
    const target = baselineKeepingActive(ruleSetV1(), tampered);
    expect(target.limits.eventLiability).toEqual({ base: '9000000.00', live: '8000000.00' });
    expect(target.limits.maxStake).toEqual(ruleSetV1().limits.maxStake);
    expect(validateRuleSet(target, tampered).isValid).toBe(true);
  });

  it('at K = 8 keeps only the part of the cap that is higher than the baseline', () => {
    // A live cap cannot be above the base one, so the mix is: base raised, live lowered.
    const tampered = active(8, { eventLiability: { base: '3000000.00', live: '1000000.00' } });
    const target = baselineKeepingActive(ruleSetV1(), tampered);
    expect(target.limits.eventLiability).toEqual({ base: '3000000.00', live: '2000000.00' });
    expect(validateRuleSet(target, tampered).isValid).toBe(true);
  });

  it('at K = 8 with the baseline cap already in place changes nothing else', () => {
    const tampered = active(8);
    const target = baselineKeepingActive(ruleSetV1(), tampered);
    expect(target).toEqual({ ...ruleSetV1(), eventLiabilityShards: 8 });
  });
});
