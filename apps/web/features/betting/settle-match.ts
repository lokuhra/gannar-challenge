import type { Balance, DemoMatchResults } from 'contracts';
import { MAX_TICKETS_PER_SETTLE } from './bff-schemas';
import { bettingApi } from './betting-api';

/** A bet this browser placed and has not settled; `ticket` is the server's signed copy of it (D913). */
export interface OpenBet {
  reserveId: string;
  matchId: string;
  /** Display only, e.g. "Home vs Away". */
  matchName?: string;
  stake: string;
  potentialPayout: string;
  ticket: string;
  selections: { market: string; selectionId: string; label: string; odds: string }[];
}

/**
 * Finishes the match and settles its open bets. The server decides each result and payout from the
 * match results and the tickets; the browser only hands the tickets back. Null when nothing to settle.
 */
export async function settleOpenBets(
  matchId: string,
  bets: readonly OpenBet[],
): Promise<{ results: DemoMatchResults; balance: Balance } | null> {
  const tickets = bets.filter((bet) => bet.matchId === matchId).map((bet) => bet.ticket);
  let last: { results: DemoMatchResults; balance: Balance } | null = null;
  for (let start = 0; start < tickets.length; start += MAX_TICKETS_PER_SETTLE) {
    const chunk = tickets.slice(start, start + MAX_TICKETS_PER_SETTLE);
    // Sequential on purpose (D915): chunks settle in order and stop at the first failure (money order).
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    const { results, balance } = await bettingApi.settleMatch({ matchId, tickets: chunk });
    last = { results, balance };
  }
  return last;
}
