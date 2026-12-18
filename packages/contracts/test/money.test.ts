import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MAX_MONEY_MINOR,
  expectedPayout,
  formatMoney,
  formatOdds,
  isPayoutMismatch,
  parseMoney,
  parseOdds,
} from '../src';

const moneyString = fc
  .tuple(fc.bigInt({ min: 0n, max: 999_999_999_999n }), fc.integer({ min: 0, max: 99 }))
  .map(([whole, cents]) => `${whole.toString()}.${cents.toString().padStart(2, '0')}`);
const oddsList = fc.array(fc.bigInt({ min: 100n, max: 999_999n }), { minLength: 1, maxLength: 6 });
const stakeMinor = fc.bigInt({ min: 1n, max: 10_000_000n });

/** Independent reference: exact rational stake*prod/100^n with half-up rounding via remainder. */
function reference(stake: bigint, odds: bigint[]): bigint {
  let numerator = stake;
  let denominator = 1n;
  for (const o of odds) {
    numerator *= o;
    denominator *= 100n;
  }
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  return remainder * 2n >= denominator ? quotient + 1n : quotient;
}

describe('parseMoney / formatMoney', () => {
  it('parses a known value to minor units', () => {
    expect(parseMoney('20.00')).toBe(2000n);
    expect(parseMoney('0.05')).toBe(5n);
    expect(formatMoney(2000n)).toBe('20.00');
    expect(formatMoney(5n)).toBe('0.05');
    expect(formatMoney(0n)).toBe('0.00');
  });

  it('round trips format(parse(x)) for generated valid strings', () => {
    fc.assert(fc.property(moneyString, (s) => formatMoney(parseMoney(s)) === s));
  });

  it('round trips parse(format(n)) for generated bigints', () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 0n, max: MAX_MONEY_MINOR }), (n) => parseMoney(formatMoney(n)) === n),
    );
  });

  it('rejects three or more decimals, missing decimals and an empty fraction', () => {
    for (const bad of ['1.234', '1.000', '1', '1.', '.50', '1.5']) {
      expect(() => parseMoney(bad), bad).toThrow();
    }
    fc.assert(
      fc.property(moneyString, fc.integer({ min: 0, max: 9 }), (s, d) => {
        expect(() => parseMoney(`${s}${d.toString()}`)).toThrow();
      }),
    );
  });

  it('rejects negatives, signs, exponents, whitespace and leading zeros', () => {
    for (const bad of ['-1.00', '+1.00', '1e2.00', '1.00e2', ' 1.00', '1.00 ', '1.00\n', '01.00', '1,00', '', '0x10.00', 'NaN', '１.00']) {
      expect(() => parseMoney(bad), JSON.stringify(bad)).toThrow();
    }
  });

  it('accepts 12 integer digits and rejects 13', () => {
    expect(parseMoney('999999999999.99')).toBe(MAX_MONEY_MINOR);
    expect(() => parseMoney('1000000000000.00')).toThrow();
    expect(formatMoney(MAX_MONEY_MINOR)).toBe('999999999999.99');
    expect(() => formatMoney(MAX_MONEY_MINOR + 1n)).toThrow();
    expect(() => formatMoney(-1n)).toThrow();
  });
});

describe('parseOdds / formatOdds', () => {
  it('scales odds by 100', () => {
    expect(parseOdds('2.30')).toBe(230n);
    expect(parseOdds('2.3')).toBe(230n);
    expect(parseOdds('4')).toBe(400n);
    expect(formatOdds(230n)).toBe('2.30');
    expect(formatOdds(100n)).toBe('1.00');
  });

  it('rejects values outside the contract pattern', () => {
    for (const bad of ['0.99', '0', '-2.00', '2.345', '10000', '1.', '.5', ' 2.0', '2.0e1', '']) {
      expect(() => parseOdds(bad), JSON.stringify(bad)).toThrow();
    }
    expect(parseOdds('9999.99')).toBe(999_999n);
  });

  it('round trips parse(format(n))', () => {
    fc.assert(fc.property(fc.bigInt({ min: 100n, max: 999_999n }), (n) => parseOdds(formatOdds(n)) === n));
  });
});

describe('expectedPayout and isPayoutMismatch', () => {
  it('computes the example of the contract (20.00 x 2.30 x 4.00 = 184.00)', () => {
    expect(expectedPayout(2000n, [230n, 400n])).toBe(18_400n);
  });

  it('rounds half up to the cent', () => {
    // 0.01 x 1.50 = 0.015 -> 0.02 ; 0.01 x 1.49 = 0.0149 -> 0.01
    expect(expectedPayout(1n, [150n])).toBe(2n);
    expect(expectedPayout(1n, [149n])).toBe(1n);
  });

  it('matches an independent bigint reference', () => {
    fc.assert(fc.property(stakeMinor, oddsList, (s, o) => expectedPayout(s, o) === reference(s, o)));
  });

  it('is a no-op for empty odds rejection', () => {
    expect(() => expectedPayout(100n, [])).toThrow();
  });

  it('tolerates exactly 1 cent and flags 2 cents, in both directions', () => {
    fc.assert(
      fc.property(stakeMinor, oddsList, (s, o) => {
        const e = reference(s, o);
        expect(isPayoutMismatch(e, s, o)).toBe(false);
        expect(isPayoutMismatch(e + 1n, s, o)).toBe(false);
        expect(isPayoutMismatch(e - 1n, s, o)).toBe(false);
        expect(isPayoutMismatch(e + 2n, s, o)).toBe(true);
        expect(isPayoutMismatch(e - 2n, s, o)).toBe(true);
      }),
    );
  });
});

describe('no float path', () => {
  it('the money helpers source has no parseFloat, Number( or toFixed', () => {
    const source = readFileSync(resolve(__dirname, '../src/money.ts'), 'utf8');
    for (const forbidden of ['parseFloat', 'Number(', 'toFixed', 'Math.']) {
      expect(source.includes(forbidden), forbidden).toBe(false);
    }
  });
});
