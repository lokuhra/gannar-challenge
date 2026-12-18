import {
  DateTimeSchema,
  EventIdSchema,
  MoneySchema,
  PlayerIdSchema,
  ReserveIdSchema,
} from 'contracts';
import { z } from 'zod';
import { MAX_PICKS, PickSchema } from '../../features/betting/bff-schemas';
import { sign, verify } from './signing';

/**
 * What the server needs to settle a bet it placed: kept by the browser, signed by the server (D913), so the
 * result and the payout are computed here from the match results and never taken from the browser.
 */
export const TicketSchema = z.strictObject({
  reserveId: ReserveIdSchema,
  playerId: PlayerIdSchema,
  matchId: EventIdSchema,
  stake: MoneySchema,
  potentialPayout: MoneySchema,
  picks: z.array(PickSchema).min(1).max(MAX_PICKS),
  /** The decision time of the reserve: names the instance of the match the outcomes come from (D134). */
  placedAt: DateTimeSchema.optional(),
});
export type Ticket = z.infer<typeof TicketSchema>;

export function issueTicket(ticket: Ticket, secret: string): string {
  return sign(secret, 'ticket', Buffer.from(JSON.stringify(ticket)).toString('base64url'));
}

/** The ticket when its signature is ours and its content is well formed, otherwise null. */
export function readTicket(signed: string, secret: string): Ticket | null {
  const data = verify(secret, 'ticket', signed);
  if (data === null) return null;
  try {
    const parsed = TicketSchema.safeParse(JSON.parse(Buffer.from(data, 'base64url').toString()));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
