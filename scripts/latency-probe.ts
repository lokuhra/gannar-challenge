// Pure part of the bet probe of scripts/latency-public.ts (T75): which match to bet on and the slip to send.
// The BFF only takes catalogue matches (LM-01..LM-144), at the price the match offers now, while it is open;
// `/api/demo/match` without an id names a match outside the catalogue, so the probe reads the list instead.

export interface ProbeMatch {
  matchId: string;
  phase: string;
  markets: {
    market: string;
    isSuspended: boolean;
    selections: { selectionId: string; odds: string }[];
  }[];
}

export interface BetSlip {
  key: string;
  matchId: string;
  stake: string;
  picks: { market: string; selectionId: string; odds: string }[];
}

/** The market of a match a bet can go on now: open and with a selection to pick. */
function openMarket(match: ProbeMatch): ProbeMatch['markets'][number] | undefined {
  return match.markets.find((item) => !item.isSuspended && item.selections.length > 0);
}

/** The matches before kickoff (PRE) with an open market, in catalogue order. */
export function allBettable(matches: readonly ProbeMatch[]): ProbeMatch[] {
  return matches.filter((match) => match.phase === 'PRE' && openMarket(match) !== undefined);
}

export function findBettable(matches: readonly ProbeMatch[]): ProbeMatch | undefined {
  return allBettable(matches)[0];
}

/** A bet of 1.00 on the first selection of the first open market, at the price the match shows, under a fresh key. */
export function betSlipOf(match: ProbeMatch, key: string): BetSlip {
  const market = openMarket(match);
  const selection = market?.selections[0];
  if (!market || !selection) throw new Error(`match ${match.matchId} has no open selection`);
  return {
    key,
    matchId: match.matchId,
    stake: '1.00',
    picks: [{ market: market.market, selectionId: selection.selectionId, odds: selection.odds }],
  };
}
