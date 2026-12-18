import type { DemoMatchResults, SettleRequest } from 'contracts';
import { bettingApi } from './betting-api';

export interface OpenBet {
  reserveId: string;
  playerId: string;
  matchId: string;
  stake: string;
  potentialPayout: string;
  selections: { market: string; selectionId: string; label: string; odds: string }[];
}

/** A bet wins when every one of its selections is the winning pick of its market. */
export function betResult(bet: OpenBet, results: DemoMatchResults): SettleRequest {
  const won = bet.selections.every((selection) =>
    results.outcomes.some(
      (outcome) =>
        outcome.market === selection.market &&
        outcome.selectionId === selection.selectionId &&
        outcome.isWinning,
    ),
  );
  return {
    reserveId: bet.reserveId,
    playerId: bet.playerId,
    result: won ? 'WON' : 'LOST',
    payout: won ? bet.potentialPayout : '0.00',
  };
}

/** Finishes the match, then settles each open bet of it. Returns null when there is nothing to settle. */
export async function settleOpenBets(
  matchId: string,
  bets: readonly OpenBet[],
): Promise<DemoMatchResults | null> {
  const mine = bets.filter((bet) => bet.matchId === matchId);
  if (mine.length === 0) return null;
  const results = await bettingApi.finishMatch(matchId);
  for (const bet of mine) await bettingApi.settle(betResult(bet, results));
  return results;
}
