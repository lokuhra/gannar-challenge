// Pure part of the bet probe of scripts/latency-public.ts (T75): which match to bet on and the slip to send.
// The BFF only takes catalogue matches (LM-01..LM-144), at the price the match offers now, while it is open;
// `/api/demo/match` without an id names a match outside the catalogue, so the probe reads the list instead.

export interface ProbeMatch {
  matchId: string;
  phase: string;
  startsAt: string;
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
  picks: { market: string; selectionId: string; odds: string; startsAt: string }[];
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
    picks: [
      {
        market: market.market,
        selectionId: selection.selectionId,
        odds: selection.odds,
        startsAt: match.startsAt,
      },
    ],
  };
}

export interface Pair {
  player: string;
  matchId: string;
}

/**
 * EVENT_CLOSED is per player and per 90-minute instance of the demo event (T83): a player that already settled a PRE
 * match cannot bet on it again. The picker rotates the players over the matches and drops a pair for good the
 * moment a bet on it answers EVENT_CLOSED, so the run goes on to a pair that is still open.
 */
export class PairPicker {
  private readonly burnt = new Set<string>();
  private cursor = 0;

  constructor(private readonly players: readonly string[]) {}

  get burntCount(): number {
    return this.burnt.size;
  }

  burn(player: string, matchId: string): void {
    this.burnt.add(`${player}\u0000${matchId}`);
  }

  /** The next pair not burnt, or undefined when none is left among these matches. */
  next(matchIds: readonly string[]): Pair | undefined {
    const count = this.players.length;
    const total = count * matchIds.length;
    for (let step = 0; step < total; step += 1) {
      const index = (this.cursor + step) % total;
      const player = this.players[index % count];
      const matchId = matchIds[Math.floor(index / count)];
      if (player === undefined || matchId === undefined) continue;
      if (this.burnt.has(`${player}\u0000${matchId}`)) continue;
      this.cursor = index + 1;
      return { player, matchId };
    }
    return undefined;
  }
}

/** Decisions of the bets the probe placed: how many were accepted and why the others were not. */
export class DecisionTally {
  private placed = 0;
  private acceptedCount = 0;
  private readonly rejected = new Map<string, number>();

  get accepted(): number {
    return this.acceptedCount;
  }

  add(decision: string | undefined, reasonCodes: readonly string[]): void {
    this.placed += 1;
    if (decision === 'ACCEPTED') {
      this.acceptedCount += 1;
      return;
    }
    const reason = reasonCodes.length > 0 ? reasonCodes.join(',') : String(decision);
    this.rejected.set(reason, (this.rejected.get(reason) ?? 0) + 1);
  }

  lines(): string[] {
    const rejected = this.placed - this.acceptedCount;
    return [
      `bets: ${String(this.placed)} placed, ${String(this.acceptedCount)} accepted, ${String(rejected)} rejected`,
      `rejected by reason: ${JSON.stringify(Object.fromEntries(this.rejected))}`,
    ];
  }
}
