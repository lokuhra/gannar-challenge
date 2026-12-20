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
  selections: {
    /** The match of the leg; absent in a single, which is of `matchId`. */
    eventId?: string;
    /** Display only. */
    eventName?: string;
    market: string;
    selectionId: string;
    label: string;
    odds: string;
  }[];
}

/**
 * The matches a bet waits for, as one key: a single's is its match id. Bets of the same matches are
 * finished together (D949).
 */
export function groupKeyOf(bet: OpenBet): string {
  const ids = bet.selections.map((selection) => selection.eventId ?? bet.matchId);
  return [...new Set(ids)].sort().join('+');
}

/** `reserveIds` names the bets whose tickets were sent. */
export interface SettledGroup {
  results: DemoMatchResults;
  balance: Balance;
  reserveIds: string[];
}

/**
 * Finishes the match, or the matches of a group key, and settles the open bets on exactly those. The server decides each result and payout from the
 * match results and the tickets; the browser only hands the tickets back. Null when nothing to settle.
 */
export async function settleOpenBets(
  groupKey: string,
  bets: readonly OpenBet[],
): Promise<SettledGroup | null> {
  const group = bets.filter((bet) => groupKeyOf(bet) === groupKey);
  const tickets = group.map((bet) => bet.ticket);
  const reserveIds = group.map((bet) => bet.reserveId);
  // Every ticket of the group has a leg on each of its matches, so any of them names the request.
  const [matchId = groupKey] = groupKey.split('+');
  let last: SettledGroup | null = null;
  for (let start = 0; start < tickets.length; start += MAX_TICKETS_PER_SETTLE) {
    const chunk = tickets.slice(start, start + MAX_TICKETS_PER_SETTLE);
    // Sequential on purpose (D915): chunks settle in order and stop at the first failure (money order).
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    const { results, balance } = await bettingApi.settleMatch({ matchId, tickets: chunk });
    last = { results, balance, reserveIds };
  }
  return last;
}
