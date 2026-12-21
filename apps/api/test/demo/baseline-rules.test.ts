import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { RuleSet } from 'contracts';
import { describe, expect, it } from 'vitest';
import { baselineKeepingActive } from '../../src/demo/baseline-rules';
import { LIVE_ODDS_POLICY_FLOOR } from '../../src/demo/live-floor';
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

// T164b (D182): the live odds floor is published by an ops script, not by the baseline, so the
// hourly reset keeps it, up to the policy floor, at any K.
describe('baselineKeepingActive live odds floor', () => {
  it.each([1, 8])('at K = %i keeps a live floor above the baseline one', (shards) => {
    const tampered = active(shards, { minOdds: { base: '1.01', live: '1.05' } });
    const target = baselineKeepingActive(ruleSetV1(), tampered);
    expect(target.limits.minOdds).toEqual({ base: '1.01', live: '1.05' });
    expect(target.limits.maxStake).toEqual(ruleSetV1().limits.maxStake);
    expect(validateRuleSet(target, tampered).isValid).toBe(true);
  });

  // T164c: only the policy floor 1.05 survives; anything higher is an operator edit like any
  // other, or a visitor setting 500.00 would shut live betting for good.
  it.each(['500.00', '1.20', '1.06', '1.5', '2'])(
    'caps a live floor of %s at the policy floor 1.05',
    (live) => {
      const tampered = active(1, { minOdds: { base: '1.01', live } });
      expect(baselineKeepingActive(ruleSetV1(), tampered).limits.minOdds).toEqual({
        base: '1.01',
        live: '1.05',
      });
    },
  );

  it('caps a huge base that stands for the live floor when there is no live value', () => {
    const tampered = active(1, { minOdds: { base: '500.00' } });
    expect(baselineKeepingActive(ruleSetV1(), tampered).limits.minOdds).toEqual({
      base: '1.01',
      live: '1.05',
    });
  });

  it('keeps a one-decimal floor under the policy one', () => {
    const tampered = active(1, { minOdds: { base: '1.01', live: '1.0' } });
    const baseline = active(1, { minOdds: { base: '1.00' } });
    const raised = active(1, { minOdds: { base: '1.01', live: '1.02' } });
    expect(baselineKeepingActive(baseline, tampered).limits.minOdds).toEqual({ base: '1.00' });
    expect(baselineKeepingActive(baseline, raised).limits.minOdds).toEqual({
      base: '1.00',
      live: '1.02',
    });
  });

  it('keeps a baseline live floor that is above the policy one', () => {
    const baseline = active(1, { minOdds: { base: '1.01', live: '1.10' } });
    const tampered = active(1, { minOdds: { base: '1.01', live: '500.00' } });
    expect(baselineKeepingActive(baseline, tampered).limits.minOdds).toEqual({
      base: '1.01',
      live: '1.10',
    });
  });

  it('does not keep a live floor that is not above the baseline one, and restores base', () => {
    const lower = active(1, { minOdds: { base: '1.03', live: '1.01' } });
    expect(baselineKeepingActive(ruleSetV1(), lower).limits.minOdds).toEqual(
      ruleSetV1().limits.minOdds,
    );
  });

  // T164d: parseOdds throws on such a value, which aborted the whole hourly reset.
  it.each(['abc', '0.50', '1.051', ''])(
    'falls back to the baseline value on an unparseable active live floor %j',
    (live) => {
      const tampered = active(1, { minOdds: { base: '1.01', live } });
      expect(baselineKeepingActive(ruleSetV1(), tampered).limits.minOdds).toEqual(
        ruleSetV1().limits.minOdds,
      );
    },
  );
});

// T164d: the ops script writes the floor literally; it must not drift from the constant.
describe('live-min-odds.sql', () => {
  it('writes and compares only the policy floor LIVE_ODDS_POLICY_FLOOR', () => {
    const script = readFileSync(path.join(__dirname, '../../db/ops/live-min-odds.sql'), 'utf8');
    const code = script
      .replace(/--.*$/gm, '')
      // The audit reason is prose.
      .replace(/'T164:[^']*'/, '');
    const literals = code.match(/\d+\.\d+/g) ?? [];
    expect(literals.length).toBeGreaterThan(0);
    expect(new Set(literals)).toEqual(new Set([LIVE_ODDS_POLICY_FLOOR]));
  });
});
