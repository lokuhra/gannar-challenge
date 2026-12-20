import { z } from 'zod';
import { RuleChangeKindSchema } from './enums';
import { DateTimeSchema, PlayerIdSchema, UuidSchema } from './primitives';

/** Daily net loss limit of a LOW player when a rule set does not name one (spec 002, D171). */
export const DEFAULT_DAILY_NET_LOSS = '25000.00';

export const LimitValueSchema = z.strictObject({
  /** Money or count as decimal string. */
  base: z.string(),
  /** Optional lower value for bets with a live selection. */
  live: z.string().optional(),
});
export type LimitValue = z.infer<typeof LimitValueSchema>;

export const SignalRuleSchema = z.strictObject({
  isEnabled: z.boolean(),
  minSample: z.int().min(0).optional(),
  windowSeconds: z.int().min(1).optional(),
  tiers: z
    .array(z.strictObject({ threshold: z.number(), points: z.int().min(0).max(100) }))
    .min(1),
});
export type SignalRule = z.infer<typeof SignalRuleSchema>;

const multiplier = z.number().min(0).max(1);

export const RuleSetSchema = z.strictObject({
  limits: z.strictObject({
    minStake: LimitValueSchema,
    maxStake: LimitValueSchema,
    maxPayout: LimitValueSchema,
    playerExposure: LimitValueSchema,
    eventLiability: LimitValueSchema,
    velocityPer10s: LimitValueSchema,
    maxSelections: LimitValueSchema,
    minOdds: LimitValueSchema,
    maxOdds: LimitValueSchema,
    /** Net loss of one player in a UTC day; absent in rule sets published before it (D171). */
    dailyNetLoss: LimitValueSchema.default({ base: DEFAULT_DAILY_NET_LOSS }),
  }),
  levelMultipliers: z.strictObject({ LOW: multiplier, MEDIUM: multiplier, HIGH: multiplier }),
  levelThresholds: z.strictObject({
    MEDIUM: z.int().min(1).max(100),
    HIGH: z.int().min(1).max(100),
    /** 101 disables automatic blocking. */
    BLOCKED: z.int().min(1).max(101),
  }),
  signals: z.strictObject({
    STAKE_SPIKE: SignalRuleSchema,
    SHARP_PROFIT: SignalRuleSchema,
    LIVE_HEAVY: SignalRuleSchema,
    BURST_CADENCE: SignalRuleSchema,
    LIMIT_PROBING: SignalRuleSchema,
    LONGSHOT_ACCA: SignalRuleSchema,
    HIGH_REJECT_RATIO: SignalRuleSchema,
  }),
  deEscalationCooldownSeconds: z.int().min(0),
  eventLiabilityShards: z.int().min(1).max(256),
  holdTtlSeconds: z.int().min(10),
});
export type RuleSet = z.infer<typeof RuleSetSchema>;

export const RuleSetVersionSchema = z.object({
  version: z.int().min(1),
  rules: RuleSetSchema,
  publishedBy: z.string(),
  publishedAt: DateTimeSchema,
  reason: z.string(),
});
export type RuleSetVersion = z.infer<typeof RuleSetVersionSchema>;

export const RuleChangeSchema = z.object({
  changeId: UuidSchema,
  kind: RuleChangeKindSchema,
  actor: z.string(),
  reason: z.string(),
  changedAt: DateTimeSchema,
  fromVersion: z.int().nullable().optional(),
  toVersion: z.int().nullable().optional(),
  playerId: PlayerIdSchema.nullable().optional(),
  diff: z.array(z.object({ path: z.string(), before: z.json(), after: z.json() })),
});
export type RuleChange = z.infer<typeof RuleChangeSchema>;
