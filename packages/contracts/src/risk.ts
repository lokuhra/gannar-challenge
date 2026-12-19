import { z } from 'zod';
import {
  BetStateSchema,
  DecisionSchema,
  ReasonCodeSchema,
  RiskLevelSchema,
  SignalCodeSchema,
} from './enums';
import {
  CurrencySchema,
  DateTimeSchema,
  MoneySchema,
  PlayerIdSchema,
  ReserveIdSchema,
  UuidSchema,
} from './primitives';
import { BalanceSchema, SelectionSchema } from './wallet';

export const SignalValueSchema = z.object({
  code: SignalCodeSchema,
  value: z.number(),
  threshold: z.number(),
  points: z.int().min(0),
});
export type SignalValue = z.infer<typeof SignalValueSchema>;

export const LimitCheckSchema = z.object({
  code: ReasonCodeSchema,
  /** Compared value (money or count as decimal string). */
  value: z.string(),
  limit: z.string(),
  isPassed: z.boolean(),
});
export type LimitCheck = z.infer<typeof LimitCheckSchema>;

export const StageTimingsSchema = z.object({
  parseMs: z.number(),
  riskMs: z.number(),
  dbMs: z.number(),
  totalMs: z.number(),
});
export type StageTimings = z.infer<typeof StageTimingsSchema>;

export const DecisionSummarySchema = z.object({
  decisionId: UuidSchema,
  reserveId: ReserveIdSchema,
  playerId: PlayerIdSchema,
  decision: DecisionSchema,
  reasonCodes: z.array(ReasonCodeSchema),
  riskLevel: RiskLevelSchema,
  currency: CurrencySchema,
  stake: MoneySchema,
  potentialPayout: MoneySchema,
  betState: BetStateSchema.nullable().optional(),
  createdAt: DateTimeSchema,
});
export type DecisionSummary = z.infer<typeof DecisionSummarySchema>;

export const DecisionDetailSchema = DecisionSummarySchema.extend({
  score: z.int().min(0).max(100),
  signals: z.array(SignalValueSchema),
  limitChecks: z.array(LimitCheckSchema),
  ruleSetVersion: z.int(),
  requestCountForPlayer: z.int(),
  timings: StageTimingsSchema,
  selections: z.array(SelectionSchema),
  balanceBefore: BalanceSchema,
  balanceAfter: BalanceSchema,
});
export type DecisionDetail = z.infer<typeof DecisionDetailSchema>;

export const PlayerRiskSummarySchema = z.object({
  playerId: PlayerIdSchema,
  displayName: z.string(),
  /** level is not LOW. */
  isRisky: z.boolean(),
  level: RiskLevelSchema,
  isLevelOverridden: z.boolean().optional(),
  score: z.int().min(0).max(100),
  topSignals: z.array(SignalCodeSchema),
  requestsAnalysed: z.int(),
  acceptedCount: z.int(),
  rejectedCount: z.int(),
  balance: BalanceSchema,
  openExposure: MoneySchema,
  lastActivityAt: DateTimeSchema.nullable(),
});
export type PlayerRiskSummary = z.infer<typeof PlayerRiskSummarySchema>;

export const PlayerRiskDetailSchema = PlayerRiskSummarySchema.extend({
  signals: z.array(SignalValueSchema),
  /** Hard limits after the level multiplier, keyed by reason code. */
  effectiveLimits: z.record(z.string(), z.string()),
  override: z
    .object({
      level: RiskLevelSchema.optional(),
      reason: z.string().optional(),
      setBy: z.string().optional(),
      setAt: DateTimeSchema.optional(),
    })
    .nullable()
    .optional(),
  levelHistory: z.array(
    z.object({ level: RiskLevelSchema, score: z.int(), changedAt: DateTimeSchema }),
  ),
  recentDecisions: z.array(DecisionSummarySchema),
  /** Demo top-ups (ledger entries of kind DEMO_TOPUP), newest first (T55b). */
  topups: z.array(z.object({ amount: MoneySchema, balanceAfter: MoneySchema, createdAt: DateTimeSchema })),
});
export type PlayerRiskDetail = z.infer<typeof PlayerRiskDetailSchema>;

/** Stages of the reserve path timed on every decision (`decisions.timings`). */
export const OPERATIONS_STAGES = ['parse', 'risk', 'db', 'total'] as const;

/**
 * Live operations (T64): the last five minutes of the decision log, across every replica. Latency is the
 * server-side time of each decision, not what a client measured.
 */
export const OperationsViewSchema = z.object({
  windowSeconds: z.int(),
  generatedAt: DateTimeSchema,
  /** One bucket per 10 s, oldest first; `perSecond` is the average rate inside the bucket. */
  requestsPerSecond: z.array(z.object({ at: DateTimeSchema, perSecond: z.number() })),
  stages: z.array(
    z.object({
      stage: z.enum(OPERATIONS_STAGES),
      count: z.int(),
      p50Ms: z.number(),
      p95Ms: z.number(),
      p99Ms: z.number(),
    }),
  ),
  accepted: z.int(),
  rejected: z.int(),
  rejectionsByReason: z.record(z.string(), z.int()),
  /** The 10 slowest decisions of the window, slowest first, with what explains each one. */
  worst: z.array(
    z.object({
      decisionId: UuidSchema,
      reserveId: ReserveIdSchema,
      playerId: PlayerIdSchema,
      decision: DecisionSchema,
      reasonCodes: z.array(ReasonCodeSchema),
      riskLevel: RiskLevelSchema,
      score: z.int().min(0).max(100),
      totalMs: z.number(),
      createdAt: DateTimeSchema,
      topSignals: z.array(SignalCodeSchema),
    }),
  ),
});
export type OperationsView = z.infer<typeof OperationsViewSchema>;
