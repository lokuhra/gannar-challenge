import {
  BalanceSchema,
  DateTimeSchema,
  DemoMatchResultsSchema,
  EventIdSchema,
  MoneySchema,
  OddsSchema,
  ReasonCodeSchema,
  ReserveIdSchema,
} from 'contracts';
import { z } from 'zod';

/**
 * Shapes of the player BFF (`/api/demo/me`, `/api/demo/wallet`, `/api/wallet/bet`, `/api/wallet/settle`).
 * The browser names picks only; the server takes the odds from the match, the player from the session
 * and the result from the match results (D913).
 */

/** Most selections in one bet slip (spec 004). */
export const MAX_PICKS = 3;

const MAX_KEY_LENGTH = 64;

export const PickSchema = z.strictObject({
  market: z.string().min(1).max(MAX_KEY_LENGTH),
  selectionId: z.string().min(1).max(MAX_KEY_LENGTH),
});
export type Pick = z.infer<typeof PickSchema>;

/** A pick of an accumulator names its match (D949); without it, it is the match of the bet. */
export const LegSchema = PickSchema.extend({ eventId: EventIdSchema.optional() });
export type Leg = z.infer<typeof LegSchema>;

/**
 * A pick of a new bet carries the price the player saw (T68) and the kickoff of the fixture they saw (T124):
 * one match id plays many instances. The bet is made on that fixture at that price or not at all.
 */
export const PlaceBetPickSchema = LegSchema.extend({
  odds: OddsSchema,
  startsAt: DateTimeSchema,
});
export type PlaceBetPick = z.infer<typeof PlaceBetPickSchema>;

/** Names one bet attempt: the browser sends the same key when it retries it (T69). */
const BetKeySchema = z.string().regex(/^[A-Za-z0-9-]{16,64}$/);

export const PlaceBetRequestSchema = z.strictObject({
  key: BetKeySchema,
  matchId: EventIdSchema,
  stake: MoneySchema,
  picks: z.array(PlaceBetPickSchema).min(1).max(MAX_PICKS),
});
export type PlaceBetRequest = z.infer<typeof PlaceBetRequestSchema>;

export const PlaceBetResponseSchema = z.discriminatedUnion('decision', [
  z.object({
    decision: z.literal('ACCEPTED'),
    reserveId: ReserveIdSchema,
    potentialPayout: MoneySchema,
    balance: BalanceSchema,
    /** Signed by the server; sent back unchanged to settle. */
    ticket: z.string(),
  }),
  z.object({
    decision: z.literal('REJECTED'),
    reasonCodes: z.array(ReasonCodeSchema),
    balance: BalanceSchema,
  }),
]);
export type PlaceBetResponse = z.infer<typeof PlaceBetResponseSchema>;

/** Most tickets in one settle call; the browser splits a longer list. */
export const MAX_TICKETS_PER_SETTLE = 50;
const MAX_TICKET_LENGTH = 4096;

export const SettleMatchRequestSchema = z.strictObject({
  matchId: EventIdSchema,
  tickets: z.array(z.string().min(1).max(MAX_TICKET_LENGTH)).min(1).max(MAX_TICKETS_PER_SETTLE),
});
export type SettleMatchRequest = z.infer<typeof SettleMatchRequestSchema>;

export const SettleMatchResponseSchema = z.object({
  results: DemoMatchResultsSchema,
  settled: z.array(
    z.object({
      reserveId: ReserveIdSchema,
      result: z.enum(['WON', 'LOST']),
      payout: MoneySchema,
    }),
  ),
  balance: BalanceSchema,
});
export type SettleMatchResponse = z.infer<typeof SettleMatchResponseSchema>;
