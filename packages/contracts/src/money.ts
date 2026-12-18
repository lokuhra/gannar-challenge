/**
 * Money and odds helpers. There is deliberately no floating-point path: every amount is a
 * `bigint` count of minor units (cents) and odds are `bigint` hundredths (2.30 -> 230n).
 *
 * Formats are exactly the OpenAPI patterns:
 *   Money `^(0|[1-9][0-9]{0,11})\.[0-9]{2}$`   (up to 12 integer digits, exactly 2 decimals)
 *   Odds  `^[1-9][0-9]{0,3}(\.[0-9]{1,2})?$`   (1 to 4 integer digits, up to 2 decimals, >= 1)
 */

export const MONEY_PATTERN = /^(0|[1-9][0-9]{0,11})\.[0-9]{2}$/;
export const ODDS_PATTERN = /^[1-9][0-9]{0,3}(\.[0-9]{1,2})?$/;

/** Largest amount the contract can express: 999999999999.99. */
export const MAX_MONEY_MINOR = 99_999_999_999_999n;
/** Odds are stored in hundredths. */
export const ODDS_SCALE = 100n;
/** Largest odds the contract can express: 9999.99. */
export const MAX_ODDS_SCALED = 999_999n;
/** Smallest odds the contract can express: 1.00. */
export const MIN_ODDS_SCALED = 100n;
/** Tolerance of the PAYOUT_MISMATCH rule (spec 002): one cent. */
export const PAYOUT_TOLERANCE_MINOR = 1n;

/** `"20.00"` -> `2000n`. Throws a `RangeError` when the string is not a valid Money. */
export function parseMoney(value: string): bigint {
  if (!MONEY_PATTERN.test(value)) throw new RangeError(`invalid money string: ${JSON.stringify(value)}`);
  return BigInt(value.replace('.', ''));
}

/** `2000n` -> `"20.00"`. Throws when negative or above the 12-integer-digit limit. */
export function formatMoney(minor: bigint): string {
  if (minor < 0n || minor > MAX_MONEY_MINOR) throw new RangeError('money out of range');
  const digits = minor.toString().padStart(3, '0');
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/** `"2.3"` -> `230n`. Throws a `RangeError` when the string is not a valid Odds. */
export function parseOdds(value: string): bigint {
  if (!ODDS_PATTERN.test(value)) throw new RangeError(`invalid odds string: ${JSON.stringify(value)}`);
  const [whole = '', fraction = ''] = value.split('.');
  return BigInt(`${whole}${fraction.padEnd(2, '0')}`);
}

/** `230n` -> `"2.30"` (always two decimals). Throws outside 1.00..9999.99. */
export function formatOdds(scaled: bigint): string {
  if (scaled < MIN_ODDS_SCALED || scaled > MAX_ODDS_SCALED) throw new RangeError('odds out of range');
  const digits = scaled.toString();
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/**
 * Payout the provider should declare: stake x product(odds), in minor units.
 *
 * Rounding rule (D101): the exact product is computed first in bigint, with no intermediate
 * rounding, and rounded ONCE at the end to the cent, half up (a remainder of exactly half a cent
 * rounds away from zero; all values are non-negative).
 */
export function expectedPayout(stakeMinor: bigint, oddsScaled: readonly bigint[]): bigint {
  if (oddsScaled.length === 0) throw new RangeError('at least one selection is required');
  let numerator = stakeMinor;
  let denominator = 1n;
  for (const odds of oddsScaled) {
    numerator *= odds;
    denominator *= ODDS_SCALE;
  }
  return (2n * numerator + denominator) / (2n * denominator);
}

/** PAYOUT_MISMATCH (spec 002): the declared payout is more than one cent away from the expected. */
export function isPayoutMismatch(
  declaredMinor: bigint,
  stakeMinor: bigint,
  oddsScaled: readonly bigint[],
): boolean {
  const difference = declaredMinor - expectedPayout(stakeMinor, oddsScaled);
  return (difference < 0n ? -difference : difference) > PAYOUT_TOLERANCE_MINOR;
}
