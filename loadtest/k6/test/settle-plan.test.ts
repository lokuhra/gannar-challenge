import { describe, expect, it } from 'vitest';
import { settlePlan } from '../src/settle-plan.ts';

describe('settlePlan', () => {
  // k6 constant-arrival-rate starts an iteration at t=0 and can fire one more at the end of the
  // window: rate * seconds / 60 settles, plus one. Every one of them needs a prepared bet.
  const cases: [number, number][] = [
    [1000, 30], // T18 low-rate run: 500 expected, 501 fired, 500 prepared
    [20_000, 60],
    [20_000, 300],
    [50, 20],
    [1, 1],
  ];

  it.each(cases)(
    'prepares at least every settle iteration (rate %i/min, %i s)',
    (rate, seconds) => {
      const plan = settlePlan(rate, seconds, 500);
      expect(plan.preparedBets).toBeGreaterThanOrEqual(plan.maxSettleIterations);
      expect(plan.maxSettleIterations).toBe(Math.floor((rate * seconds) / 60) + 1);
    },
  );

  it('keeps the settle count threshold at the expected volume', () => {
    expect(settlePlan(20_000, 60, 500).expectedSettles).toBe(20_000);
  });
});
