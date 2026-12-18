import {
  expectedPayout,
  formatMoney,
  MAX_MONEY_MINOR,
  ODDS_SCALE,
  parseMoney,
  parseOdds,
} from 'contracts';

/** Product of the odds in hundredths, rounded once half up (display only; the API recomputes). */
export function totalOdds(odds: readonly string[]): string {
  let numerator = 1n;
  let denominator = 1n;
  for (const value of odds) {
    numerator *= parseOdds(value);
    denominator *= ODDS_SCALE;
  }
  const scaled = (2n * numerator * ODDS_SCALE + denominator) / (2n * denominator);
  const digits = scaled.toString().padStart(3, '0');
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/** A stake is a Money string above zero. */
export function isValidStake(stake: string): boolean {
  try {
    return parseMoney(stake) > 0n;
  } catch {
    return false;
  }
}

/** Payout the provider must declare (contract helper), or null when it cannot be computed. */
export function potentialPayout(stake: string, odds: readonly string[]): string | null {
  if (odds.length === 0 || !isValidStake(stake)) return null;
  const payout = expectedPayout(parseMoney(stake), odds.map(parseOdds));
  return payout > MAX_MONEY_MINOR ? null : formatMoney(payout);
}
