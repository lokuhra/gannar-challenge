import { z } from 'zod';

/** Enums of contracts/openapi.yaml as `as const` arrays plus zod enums. The parity test compares them. */

export const RISK_LEVELS = ['LOW', 'MEDIUM', 'HIGH', 'BLOCKED'] as const;
export const RiskLevelSchema = z.enum(RISK_LEVELS);
export type RiskLevel = z.infer<typeof RiskLevelSchema>;

export const DECISIONS = ['ACCEPTED', 'REJECTED'] as const;
export const DecisionSchema = z.enum(DECISIONS);
export type Decision = z.infer<typeof DecisionSchema>;

export const BET_STATES = ['RESERVED', 'DEBITED', 'SETTLED', 'CANCELLED', 'EXPIRED'] as const;
export const BetStateSchema = z.enum(BET_STATES);
export type BetState = z.infer<typeof BetStateSchema>;

export const REASON_CODES = [
  'INSUFFICIENT_FUNDS',
  'STAKE_BELOW_MIN',
  'STAKE_ABOVE_MAX',
  'PAYOUT_ABOVE_MAX',
  'PLAYER_EXPOSURE_LIMIT',
  'EVENT_LIABILITY_LIMIT',
  'VELOCITY_LIMIT',
  'TOO_MANY_SELECTIONS',
  'ODDS_OUT_OF_RANGE',
  'PAYOUT_MISMATCH',
  'CURRENCY_MISMATCH',
  'PLAYER_BLOCKED',
  'DUPLICATE_SELECTION',
  'ALREADY_CANCELLED',
  'UNKNOWN_PLAYER',
  'MARKET_SUSPENDED',
  'ODDS_CHANGED',
  'EVENT_CLOSED',
  'SAME_EVENT_LEGS',
  'DAILY_LOSS_LIMIT',
] as const;
export const ReasonCodeSchema = z.enum(REASON_CODES);
export type ReasonCode = z.infer<typeof ReasonCodeSchema>;

export const SIGNAL_CODES = [
  'STAKE_SPIKE',
  'SHARP_PROFIT',
  'LIVE_HEAVY',
  'BURST_CADENCE',
  'LIMIT_PROBING',
  'LONGSHOT_ACCA',
  'HIGH_REJECT_RATIO',
] as const;
export const SignalCodeSchema = z.enum(SIGNAL_CODES);
export type SignalCode = z.infer<typeof SignalCodeSchema>;

export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'IDEMPOTENCY_CONFLICT',
  'INVALID_STATE',
  'RESERVE_EXPIRED',
  'PAYOUT_EXCEEDS_POTENTIAL',
  'RULESET_STALE',
  'RULESET_INVALID',
  'RATE_LIMITED',
  'OVERLOADED',
  'INTERNAL',
] as const;
export const ErrorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

// Inline enums of the contract (no component name there; named here).

export const SETTLE_RESULTS = ['WON', 'LOST', 'VOID'] as const;
export const SettleResultSchema = z.enum(SETTLE_RESULTS);
export type SettleResult = z.infer<typeof SettleResultSchema>;

export const OPERATION_KINDS = ['DEBIT', 'SETTLE', 'CANCEL'] as const;
export const OperationKindSchema = z.enum(OPERATION_KINDS);
export type OperationKind = z.infer<typeof OperationKindSchema>;

export const OPERATION_OUTCOMES = ['APPLIED', 'ALREADY_APPLIED'] as const;
export const OperationOutcomeSchema = z.enum(OPERATION_OUTCOMES);
export type OperationOutcome = z.infer<typeof OperationOutcomeSchema>;

export const PLAYER_SORTS = ['score', 'requests', 'exposure', 'lastActivity'] as const;
export const PlayerSortSchema = z.enum(PLAYER_SORTS);
export type PlayerSort = z.infer<typeof PlayerSortSchema>;

export const DEMO_PROFILES = ['casual', 'high_roller', 'sharp', 'bot', 'prober', 'chaser'] as const;
export const DemoProfileSchema = z.enum(DEMO_PROFILES);
export type DemoProfile = z.infer<typeof DemoProfileSchema>;

export const RULE_CHANGE_KINDS = [
  'RULESET_PUBLISHED',
  'LEVEL_OVERRIDE_SET',
  'LEVEL_OVERRIDE_CLEARED',
] as const;
export const RuleChangeKindSchema = z.enum(RULE_CHANGE_KINDS);
export type RuleChangeKind = z.infer<typeof RuleChangeKindSchema>;

export const OPERATOR_ROLES = ['viewer', 'operator'] as const;
export const OperatorRoleSchema = z.enum(OPERATOR_ROLES);
export type OperatorRole = z.infer<typeof OperatorRoleSchema>;

/** Overview.reconciliationStatus (adds UNKNOWN). */
export const OVERVIEW_RECONCILIATION_STATUSES = ['OK', 'MISMATCH', 'UNKNOWN'] as const;
export const OverviewReconciliationStatusSchema = z.enum(OVERVIEW_RECONCILIATION_STATUSES);
export type OverviewReconciliationStatus = z.infer<typeof OverviewReconciliationStatusSchema>;

/** Reconciliation.status. */
export const RECONCILIATION_STATUSES = ['OK', 'MISMATCH'] as const;
export const ReconciliationStatusSchema = z.enum(RECONCILIATION_STATUSES);
export type ReconciliationStatus = z.infer<typeof ReconciliationStatusSchema>;

/** Where a demo match is in its play (T67); `FT` from the final whistle. */
export const MATCH_PHASES = ['PRE', '1H', 'HT', '2H', 'FT'] as const;
export const MatchPhaseSchema = z.enum(MATCH_PHASES);
export type MatchPhase = z.infer<typeof MatchPhaseSchema>;

export const MATCH_EVENT_TYPES = ['GOAL', 'CORNER', 'YELLOW_CARD', 'RED_CARD'] as const;
export const MatchEventTypeSchema = z.enum(MATCH_EVENT_TYPES);
export type MatchEventType = z.infer<typeof MatchEventTypeSchema>;

/** What locks the markets of a live match for a few seconds. */
export const SUSPENSION_REASONS = ['GOAL', 'RED_CARD'] as const;
export const SuspensionReasonSchema = z.enum(SUSPENSION_REASONS);

export const TEAM_SIDES = ['home', 'away'] as const;
export const TeamSideSchema = z.enum(TEAM_SIDES);

/** What a demo top-up did (T55a). */
export const TOPUP_OUTCOMES = ['TOPPED_UP', 'NOT_NEEDED', 'COOLDOWN'] as const;
export const TopupOutcomeSchema = z.enum(TOPUP_OUTCOMES);

/** Every enum by name, for the parity test against the OpenAPI document. */
export const enumRegistry: Record<string, readonly string[]> = {
  RiskLevel: RISK_LEVELS,
  TopupOutcome: TOPUP_OUTCOMES,
  OperationsStage: ['parse', 'risk', 'db', 'total'],
  Decision: DECISIONS,
  BetState: BET_STATES,
  ReasonCode: REASON_CODES,
  SignalCode: SIGNAL_CODES,
  ErrorCode: ERROR_CODES,
  SettleResult: SETTLE_RESULTS,
  OperationKind: OPERATION_KINDS,
  OperationOutcome: OPERATION_OUTCOMES,
  PlayerSort: PLAYER_SORTS,
  DemoProfile: DEMO_PROFILES,
  RuleChangeKind: RULE_CHANGE_KINDS,
  OperatorRole: OPERATOR_ROLES,
  OverviewReconciliationStatus: OVERVIEW_RECONCILIATION_STATUSES,
  ReconciliationStatus: RECONCILIATION_STATUSES,
  MatchPhase: MATCH_PHASES,
  MatchEventType: MATCH_EVENT_TYPES,
  SuspensionReason: SUSPENSION_REASONS,
  TeamSide: TEAM_SIDES,
};
