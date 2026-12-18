import {
  expectedPayout,
  formatMoney,
  formatOdds,
  isPayoutMismatch,
  parseMoney,
  parseOdds,
  REASON_CODES,
  type LimitCheck,
  type LimitValue,
  type ReasonCode,
  type ReserveRequest,
  type RuleSet,
} from 'contracts';

/** Outcome of the checks that need no database state (spec 003 hot path, step 2). */
export interface PureCheckResult {
  /** Failed reason codes, once each, in contract enum order. */
  readonly reasonCodes: ReasonCode[];
  /** Every check evaluated, passed or not (spec 002 decision explanation). */
  readonly limitChecks: LimitCheck[];
  /** When the demo events of the bet were priced (T47c); absent when none was. */
  readonly pricedAt?: string;
}

/** True when any selection is live: live bets use the lower `live` limits (spec 002). */
export function isLiveBet(request: ReserveRequest): boolean {
  return request.selections.some((selection) => selection.isLive);
}

function limitFor(limit: LimitValue, isLive: boolean): string {
  return isLive && limit.live !== undefined ? limit.live : limit.base;
}

function check(code: ReasonCode, value: string, limit: string, isPassed: boolean): LimitCheck {
  return { code, value, limit, isPassed };
}

/** TOO_MANY_SELECTIONS (spec 002): selections > maxSelections. */
function checkSelectionCount(request: ReserveRequest, rules: RuleSet, isLive: boolean): LimitCheck {
  const limit = BigInt(limitFor(rules.limits.maxSelections, isLive));
  const count = BigInt(request.selections.length);
  return check('TOO_MANY_SELECTIONS', count.toString(), limit.toString(), count <= limit);
}

/** ODDS_OUT_OF_RANGE (spec 002): any odds < minOdds or > maxOdds; reports the extremes. */
function checkOddsRange(
  oddsScaled: readonly bigint[],
  rules: RuleSet,
  isLive: boolean,
): LimitCheck[] {
  const minOdds = parseOdds(limitFor(rules.limits.minOdds, isLive));
  const maxOdds = parseOdds(limitFor(rules.limits.maxOdds, isLive));
  const lowest = oddsScaled.reduce((low, odds) => (odds < low ? odds : low));
  const highest = oddsScaled.reduce((high, odds) => (odds > high ? odds : high));
  return [
    check('ODDS_OUT_OF_RANGE', formatOdds(lowest), formatOdds(minOdds), lowest >= minOdds),
    check('ODDS_OUT_OF_RANGE', formatOdds(highest), formatOdds(maxOdds), highest <= maxOdds),
  ];
}

/**
 * PAYOUT_MISMATCH (spec 002, D101): the declared payout is more than one cent away from
 * stake x product(odds). A declared payout below the stake is also a mismatch: odds are >= 1, so
 * it can only come from rounding abuse, and the bet would carry a negative liability.
 */
function checkPayout(request: ReserveRequest, oddsScaled: readonly bigint[]): LimitCheck {
  const stake = parseMoney(request.stake);
  const declared = parseMoney(request.potentialPayout);
  const expected = expectedPayout(stake, oddsScaled);
  const isPassed = !isPayoutMismatch(declared, stake, oddsScaled) && declared >= stake;
  return check('PAYOUT_MISMATCH', formatMoney(declared), formatCents(expected), isPassed);
}

/**
 * Exact decimal string of a non-negative amount of cents with no upper bound. The expected payout
 * of a long-odds accumulator can pass the largest Money (500.00 over five legs at odds 100 is
 * 5,000,000,000,000.00); `formatMoney` would throw and turn a REJECTED bet into a 500 (T40a). The
 * declared payout is always valid Money, so a payout that large is a PAYOUT_MISMATCH anyway, and
 * `LimitCheck.limit` is a plain string in the contract.
 */
function formatCents(minor: bigint): string {
  const digits = minor.toString().padStart(3, '0');
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/** DUPLICATE_SELECTION (spec 002): the same event and market twice. */
function checkDuplicates(request: ReserveRequest): LimitCheck {
  const keys = request.selections.map((selection) =>
    JSON.stringify([selection.eventId, selection.market]),
  );
  const duplicates = keys.length - new Set(keys).size;
  return check('DUPLICATE_SELECTION', duplicates.toString(), '0', duplicates === 0);
}

/**
 * SAME_EVENT_LEGS (T47a C2): two markets of one event in one bet. Their outcomes are correlated
 * (a correct score implies the match winner), so multiplying their odds as if independent prices a
 * ~12% event at ~56x. A repeated market is DUPLICATE_SELECTION and is not counted here.
 */
function checkSameEventLegs(request: ReserveRequest): LimitCheck {
  const marketsByEvent = new Map<string, Set<string>>();
  for (const selection of request.selections) {
    const markets = marketsByEvent.get(selection.eventId) ?? new Set<string>();
    markets.add(selection.market);
    marketsByEvent.set(selection.eventId, markets);
  }
  let extra = 0;
  for (const markets of marketsByEvent.values()) extra += markets.size - 1;
  return check('SAME_EVENT_LEGS', extra.toString(), '0', extra === 0);
}

/** What the server offers for the demo matches it generates (T47); see `DemoPriceGuard`. */
export interface PriceGuard {
  verdict(
    selections: ReserveRequest['selections'],
    playerId?: string,
  ): { suspended: number; changed: number; pricedAt?: Date };
}

/** MARKET_SUSPENDED and ODDS_CHANGED (T47): the market is closed or the price is not the server's. */
function checkPrices(
  request: ReserveRequest,
  guard: PriceGuard,
): { checks: LimitCheck[]; pricedAt: string | undefined } {
  const { suspended, changed, pricedAt } = guard.verdict(request.selections, request.playerId);
  return {
    checks: [
      check('MARKET_SUSPENDED', suspended.toString(), '0', suspended === 0),
      check('ODDS_CHANGED', changed.toString(), '0', changed === 0),
    ],
    pricedAt: pricedAt?.toISOString(),
  };
}

/**
 * Runs the checks of a reserve that depend only on the request and the rule set. Their result is
 * passed to `wallet_reserve`, which adds the stateful hard limits under the wallet lock and writes
 * the decision either way (a rejected bet is still recorded, spec 002 CA-7).
 */
export function evaluatePureChecks(
  request: ReserveRequest,
  rules: RuleSet,
  prices?: PriceGuard,
): PureCheckResult {
  const isLive = isLiveBet(request);
  const oddsScaled = request.selections.map((selection) => parseOdds(selection.odds));
  const priced = prices === undefined ? undefined : checkPrices(request, prices);
  const limitChecks = [
    checkSelectionCount(request, rules, isLive),
    ...checkOddsRange(oddsScaled, rules, isLive),
    checkPayout(request, oddsScaled),
    checkDuplicates(request),
    checkSameEventLegs(request),
    ...(priced?.checks ?? []),
  ];
  const failed = new Set(limitChecks.filter((item) => !item.isPassed).map((item) => item.code));
  return {
    reasonCodes: REASON_CODES.filter((code) => failed.has(code)),
    limitChecks,
    ...(priced?.pricedAt === undefined ? {} : { pricedAt: priced.pricedAt }),
  };
}
