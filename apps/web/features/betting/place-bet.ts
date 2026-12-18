import type { Balance, ReasonCode } from 'contracts';
import { ApiFailure, bettingApi } from './betting-api';
import { potentialPayout } from './slip-math';
import type { SlipSelection } from './slip-store';

export interface PlaceBetInput {
  playerId: string;
  currency: string;
  stake: string;
  selections: readonly SlipSelection[];
}

export type PlaceBetResult =
  | { kind: 'accepted'; reserveId: string; potentialPayout: string; balance: Balance }
  | { kind: 'rejected'; reasonCodes: ReasonCode[]; balance: Balance }
  | { kind: 'error'; code: string };

/**
 * Provider flow of one bet: reserve, and only when ACCEPTED debit the same reserve id.
 * A rejection never debits, and its balance is the unchanged one the API returned.
 */
export async function placeBet(input: PlaceBetInput): Promise<PlaceBetResult> {
  const payout = potentialPayout(
    input.stake,
    input.selections.map((selection) => selection.odds),
  );
  if (payout === null) return { kind: 'error', code: 'VALIDATION_FAILED' };
  const reserveId = `B-${crypto.randomUUID()}`;
  try {
    const decision = await bettingApi.reserve({
      reserveId,
      playerId: input.playerId,
      currency: input.currency,
      stake: input.stake,
      potentialPayout: payout,
      selections: input.selections.map(({ eventId, market, odds, isLive }) => ({
        eventId,
        market,
        odds,
        isLive,
      })),
    });
    if (decision.decision === 'REJECTED') {
      return { kind: 'rejected', reasonCodes: decision.reasonCodes, balance: decision.balance };
    }
    const debit = await bettingApi.debit({
      reserveId,
      playerId: input.playerId,
      amount: input.stake,
    });
    return { kind: 'accepted', reserveId, potentialPayout: payout, balance: debit.balance };
  } catch (error) {
    return { kind: 'error', code: error instanceof ApiFailure ? error.code : 'INTERNAL' };
  }
}
