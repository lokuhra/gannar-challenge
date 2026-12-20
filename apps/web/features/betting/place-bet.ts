import type { Balance, ReasonCode } from 'contracts';
import { ApiFailure, bettingApi } from './betting-api';
import { isValidStake } from './slip-math';
import type { SlipSelection } from './slip-store';

export interface PlaceBetInput {
  /** Names this attempt; the same on a retry (T69). */
  key: string;
  matchId: string;
  stake: string;
  selections: readonly SlipSelection[];
}

export type PlaceBetResult =
  | {
      kind: 'accepted';
      reserveId: string;
      potentialPayout: string;
      balance: Balance;
      ticket: string;
    }
  | { kind: 'rejected'; reasonCodes: ReasonCode[]; balance: Balance }
  | { kind: 'error'; code: string };

/**
 * One bet through the player BFF, which reserves and, only when ACCEPTED, debits the same reserve
 * (spec 003). A rejection never debits; its balance is the unchanged one the API returned.
 */
export async function placeBet(input: PlaceBetInput): Promise<PlaceBetResult> {
  if (input.selections.length === 0 || !isValidStake(input.stake)) {
    return { kind: 'error', code: 'VALIDATION_FAILED' };
  }
  try {
    const answer = await bettingApi.placeBet({
      key: input.key,
      matchId: input.matchId,
      stake: input.stake,
      picks: input.selections.map(({ eventId, market, selectionId, odds, startsAt }) => ({
        market,
        selectionId,
        odds,
        startsAt,
        // A single names its match once, in `matchId`.
        ...(input.selections.length > 1 ? { eventId } : {}),
      })),
    });
    if (answer.decision === 'REJECTED') {
      return { kind: 'rejected', reasonCodes: answer.reasonCodes, balance: answer.balance };
    }
    const { reserveId, potentialPayout, balance, ticket } = answer;
    return { kind: 'accepted', reserveId, potentialPayout, balance, ticket };
  } catch (error) {
    return { kind: 'error', code: error instanceof ApiFailure ? error.code : 'INTERNAL' };
  }
}
