import { z } from 'zod';
import {
  BetStateSchema,
  DecisionSchema,
  OperationKindSchema,
  OperationOutcomeSchema,
  ReasonCodeSchema,
  RiskLevelSchema,
  SettleResultSchema,
} from './enums';
import {
  CurrencySchema,
  DateTimeSchema,
  EventIdSchema,
  MoneySchema,
  OddsSchema,
  PlayerIdSchema,
  ReserveIdSchema,
  UuidSchema,
} from './primitives';

export const SelectionSchema = z.strictObject({
  eventId: EventIdSchema,
  market: z.string().min(1).max(120),
  odds: OddsSchema,
  isLive: z.boolean(),
  /** Id of the chosen selection within the market (`market.label`); required on demo events (T47a, H1). */
  selectionId: z.string().min(1).max(128).optional(),
});
export type Selection = z.infer<typeof SelectionSchema>;

export const ReserveRequestSchema = z.strictObject({
  reserveId: ReserveIdSchema,
  playerId: PlayerIdSchema,
  currency: CurrencySchema,
  stake: MoneySchema,
  potentialPayout: MoneySchema,
  selections: z.array(SelectionSchema).min(1).max(50),
});
export type ReserveRequest = z.infer<typeof ReserveRequestSchema>;

export const BalanceSchema = z.object({
  playerId: PlayerIdSchema,
  currency: CurrencySchema,
  total: MoneySchema,
  held: MoneySchema,
  available: MoneySchema,
});
export type Balance = z.infer<typeof BalanceSchema>;

export const ReserveResponseSchema = z.object({
  reserveId: ReserveIdSchema,
  decisionId: UuidSchema,
  decision: DecisionSchema,
  reasonCodes: z.array(ReasonCodeSchema),
  riskLevel: RiskLevelSchema,
  ruleSetVersion: z.int(),
  balance: BalanceSchema,
  holdExpiresAt: DateTimeSchema.nullable().optional(),
  idempotentReplay: z.boolean(),
  decidedAt: DateTimeSchema,
});
export type ReserveResponse = z.infer<typeof ReserveResponseSchema>;

export const DebitRequestSchema = z.strictObject({
  reserveId: ReserveIdSchema,
  playerId: PlayerIdSchema,
  /** Must equal the reserved stake. */
  amount: MoneySchema,
});
export type DebitRequest = z.infer<typeof DebitRequestSchema>;

export const SettleRequestSchema = z.strictObject({
  reserveId: ReserveIdSchema,
  playerId: PlayerIdSchema,
  result: SettleResultSchema,
  /** WON: amount to pay, at most potentialPayout. LOST and VOID: 0.00. */
  payout: MoneySchema,
});
export type SettleRequest = z.infer<typeof SettleRequestSchema>;

export const CancelRequestSchema = z.strictObject({
  reserveId: ReserveIdSchema,
  playerId: PlayerIdSchema,
  reason: z.string().max(200).optional(),
});
export type CancelRequest = z.infer<typeof CancelRequestSchema>;

export const OperationResponseSchema = z.object({
  reserveId: ReserveIdSchema,
  operation: OperationKindSchema,
  /** ALREADY_APPLIED for a debit that an earlier settle already charged. */
  outcome: OperationOutcomeSchema,
  betState: BetStateSchema,
  balance: BalanceSchema,
  idempotentReplay: z.boolean(),
  processedAt: DateTimeSchema,
});
export type OperationResponse = z.infer<typeof OperationResponseSchema>;

export const ParkedResponseSchema = z.object({
  reserveId: ReserveIdSchema,
  operation: OperationKindSchema,
  status: z.literal('PARKED'),
  parkedAt: DateTimeSchema,
});
export type ParkedResponse = z.infer<typeof ParkedResponseSchema>;

export const ParkedEventSchema = z.object({
  reserveId: ReserveIdSchema,
  operation: OperationKindSchema,
  payload: z.record(z.string(), z.unknown()),
  parkedAt: DateTimeSchema,
  deadLetteredAt: DateTimeSchema.nullable().optional(),
});
export type ParkedEvent = z.infer<typeof ParkedEventSchema>;
