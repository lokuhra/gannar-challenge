import { z } from 'zod';
import {
  OperatorRoleSchema,
  OverviewReconciliationStatusSchema,
  ReconciliationStatusSchema,
  RiskLevelSchema,
} from './enums';
import { DateTimeSchema } from './primitives';
import { RuleSetSchema } from './rules';

export const OperatorSchema = z.object({ username: z.string(), role: OperatorRoleSchema });
export type Operator = z.infer<typeof OperatorSchema>;

export const LoginRequestSchema = z.strictObject({
  username: z.string().min(1).max(64),
  password: z.string().min(1).max(256),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const LevelOverrideRequestSchema = z.strictObject({
  /** null clears the override. */
  level: RiskLevelSchema.nullable(),
  reason: z.string().min(5).max(500),
});
export type LevelOverrideRequest = z.infer<typeof LevelOverrideRequestSchema>;

export const PublishRuleSetRequestSchema = z.strictObject({
  /** Version the operator edited; 409 if it is no longer active. */
  baseVersion: z.int().min(1),
  rules: RuleSetSchema,
  reason: z.string().min(5).max(500),
});
export type PublishRuleSetRequest = z.infer<typeof PublishRuleSetRequestSchema>;

export const OverviewSchema = z.object({
  requestsPerSecond: z.number(),
  acceptedLastMinute: z.int(),
  rejectedLastMinute: z.int(),
  rejectionsByReason: z.record(z.string(), z.int()),
  p99Ms: z.number(),
  playersByLevel: z.record(z.string(), z.int()),
  reconciliationStatus: OverviewReconciliationStatusSchema,
  deadLetterCount: z.int(),
  activeRuleSetVersion: z.int(),
  /** API instances that reported in the last 10 s. */
  instances: z.int(),
});
export type Overview = z.infer<typeof OverviewSchema>;

export const ReconciliationSchema = z.object({
  status: ReconciliationStatusSchema,
  checkedAt: DateTimeSchema,
  walletsChecked: z.int(),
  mismatches: z.int(),
  negativeBalances: z.int(),
  exposureBreaches: z.int(),
});
export type Reconciliation = z.infer<typeof ReconciliationSchema>;

/** `{ items, nextCursor }` page used by every backoffice list. */
export function pageOf<T extends z.ZodType>(
  item: T,
): z.ZodObject<{ items: z.ZodArray<T>; nextCursor: z.ZodOptional<z.ZodNullable<z.ZodString>> }> {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable().optional() });
}
