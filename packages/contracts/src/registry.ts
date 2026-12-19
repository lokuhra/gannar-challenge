import type { ZodType } from 'zod';
import {
  LevelOverrideRequestSchema,
  LoginRequestSchema,
  OperatorSchema,
  OverviewSchema,
  PublishRuleSetRequestSchema,
  ReconciliationSchema,
  pageOf,
} from './backoffice';
import {
  CreateDemoPlayersRequestSchema,
  DemoBetSchema,
  DemoMatchListSchema,
  DemoMatchResultsSchema,
  DemoResultsRequestSchema,
  DemoMatchSchema,
  DemoPlayerSchema,
  PlayerAuthStateSchema,
  PlayerRevokeTokenRequestSchema,
  PlayerTopupRequestSchema,
  PlayerTopupResultSchema,
  PlayerLoginRequestSchema,
  PlayerSessionSchema,
} from './demo';
import {
  BetStateSchema,
  DecisionSchema,
  ErrorCodeSchema,
  ReasonCodeSchema,
  RiskLevelSchema,
  SignalCodeSchema,
} from './enums';
import { ErrorSchema } from './errors';
import {
  CurrencySchema,
  EventIdSchema,
  MoneySchema,
  OddsSchema,
  PlayerIdSchema,
  ReserveIdSchema,
} from './primitives';
import {
  DecisionDetailSchema,
  DecisionSummarySchema,
  LimitCheckSchema,
  OperationsViewSchema,
  PlayerRiskDetailSchema,
  PlayerRiskSummarySchema,
  SignalValueSchema,
  StageTimingsSchema,
} from './risk';
import {
  LimitValueSchema,
  RuleChangeSchema,
  RuleSetSchema,
  RuleSetVersionSchema,
  SignalRuleSchema,
} from './rules';
import {
  BalanceSchema,
  CancelRequestSchema,
  DebitRequestSchema,
  OperationResponseSchema,
  ParkedEventSchema,
  ParkedResponseSchema,
  ReserveRequestSchema,
  ReserveResponseSchema,
  SelectionSchema,
  SettleRequestSchema,
} from './wallet';

export { enumRegistry } from './enums';

/** Zod counterpart of every `components.schemas` entry, keyed by the OpenAPI name. */
export const schemaRegistry: Record<string, ZodType> = {
  Money: MoneySchema,
  Odds: OddsSchema,
  Currency: CurrencySchema,
  PlayerId: PlayerIdSchema,
  ReserveId: ReserveIdSchema,
  EventId: EventIdSchema,
  RiskLevel: RiskLevelSchema,
  Decision: DecisionSchema,
  BetState: BetStateSchema,
  ReasonCode: ReasonCodeSchema,
  SignalCode: SignalCodeSchema,
  ErrorCode: ErrorCodeSchema,
  Selection: SelectionSchema,
  ReserveRequest: ReserveRequestSchema,
  Balance: BalanceSchema,
  ReserveResponse: ReserveResponseSchema,
  DebitRequest: DebitRequestSchema,
  SettleRequest: SettleRequestSchema,
  CancelRequest: CancelRequestSchema,
  OperationResponse: OperationResponseSchema,
  ParkedResponse: ParkedResponseSchema,
  ParkedEvent: ParkedEventSchema,
  Error: ErrorSchema,
  SignalValue: SignalValueSchema,
  LimitCheck: LimitCheckSchema,
  StageTimings: StageTimingsSchema,
  DecisionSummary: DecisionSummarySchema,
  DecisionDetail: DecisionDetailSchema,
  PlayerRiskSummary: PlayerRiskSummarySchema,
  PlayerRiskDetail: PlayerRiskDetailSchema,
  LimitValue: LimitValueSchema,
  SignalRule: SignalRuleSchema,
  RuleSet: RuleSetSchema,
  RuleSetVersion: RuleSetVersionSchema,
  RuleChange: RuleChangeSchema,
  Overview: OverviewSchema,
  OperationsView: OperationsViewSchema,
  Reconciliation: ReconciliationSchema,
  Operator: OperatorSchema,
  DemoBet: DemoBetSchema,
  DemoMatch: DemoMatchSchema,
  DemoPlayer: DemoPlayerSchema,
};

/** `{ '<operationId>.<status>': Error }` for each listed status. */
function errors(operationId: string, statuses: readonly string[]): Record<string, ZodType> {
  return Object.fromEntries(statuses.map((status) => [`${operationId}.${status}`, ErrorSchema]));
}

/**
 * Every JSON request and response body of every operation, keyed `<operationId>.request` or
 * `<operationId>.<status>`. Bodies that are a `$ref` reuse the very same schema instance as
 * `schemaRegistry`; inline ones (login, pages, overrides...) are defined in this package.
 */
export const bodyRegistry: Record<string, ZodType> = {
  'reserve.request': ReserveRequestSchema,
  'reserve.200': ReserveResponseSchema,
  ...errors('reserve', ['400', '401', '409', '503']),

  'debit.request': DebitRequestSchema,
  'debit.200': OperationResponseSchema,
  'debit.202': ParkedResponseSchema,
  ...errors('debit', ['400', '401', '409', '503']),

  'settle.request': SettleRequestSchema,
  'settle.200': OperationResponseSchema,
  'settle.202': ParkedResponseSchema,
  ...errors('settle', ['400', '401', '409', '422', '503']),

  'cancel.request': CancelRequestSchema,
  'cancel.200': OperationResponseSchema,
  'cancel.202': ParkedResponseSchema,
  ...errors('cancel', ['400', '401', '409', '503']),

  'login.request': LoginRequestSchema,
  'login.200': OperatorSchema,
  ...errors('login', ['401', '429']),
  'me.200': OperatorSchema,
  ...errors('me', ['401']),

  ...errors('streamOverview', ['401']),
  'getOverview.200': OverviewSchema,
  ...errors('getOverview', ['401']),
  'getOperations.200': OperationsViewSchema,
  ...errors('getOperations', ['401']),

  'listPlayers.200': pageOf(PlayerRiskSummarySchema),
  ...errors('listPlayers', ['401']),
  'getPlayer.200': PlayerRiskDetailSchema,
  ...errors('getPlayer', ['401', '404']),
  'setLevelOverride.request': LevelOverrideRequestSchema,
  'setLevelOverride.200': PlayerRiskDetailSchema,
  ...errors('setLevelOverride', ['400', '401', '403', '404']),

  'listDecisions.200': pageOf(DecisionSummarySchema),
  ...errors('listDecisions', ['401']),
  'getDecision.200': DecisionDetailSchema,
  ...errors('getDecision', ['401', '404']),

  'getActiveRuleSet.200': RuleSetVersionSchema,
  ...errors('getActiveRuleSet', ['401']),
  'publishRuleSet.request': PublishRuleSetRequestSchema,
  'publishRuleSet.201': RuleSetVersionSchema,
  ...errors('publishRuleSet', ['400', '401', '403', '409']),
  'listRuleChanges.200': pageOf(RuleChangeSchema),
  ...errors('listRuleChanges', ['401']),
  'getRuleSetVersion.200': RuleSetVersionSchema,
  ...errors('getRuleSetVersion', ['401', '404']),

  'getReconciliation.200': ReconciliationSchema,
  ...errors('getReconciliation', ['401']),
  'listDeadLetters.200': pageOf(ParkedEventSchema),
  ...errors('listDeadLetters', ['401']),

  'getDemoMatch.200': DemoMatchSchema,
  'listDemoMatches.200': DemoMatchListSchema,
  'finishDemoMatch.request': DemoResultsRequestSchema,
  'finishDemoMatch.200': DemoMatchResultsSchema,
  ...errors('finishDemoMatch', ['404']),
  'listDemoPlayers.200': DemoPlayerSchema.array(),
  'createDemoPlayers.request': CreateDemoPlayersRequestSchema,
  'createDemoPlayers.201': DemoPlayerSchema.array(),
  ...errors('createDemoPlayers', ['400']),
  'loginDemoPlayer.request': PlayerLoginRequestSchema,
  'loginDemoPlayer.200': PlayerSessionSchema,
  ...errors('loginDemoPlayer', ['401', '429']),
  'getDemoPlayerAuth.200': PlayerAuthStateSchema,
  ...errors('getDemoPlayerAuth', ['404']),
  ...errors('revokeDemoPlayerSessions', ['404']),
  'revokeDemoPlayerToken.request': PlayerRevokeTokenRequestSchema,
  ...errors('revokeDemoPlayerToken', ['400', '404']),
  'topUpDemoPlayer.request': PlayerTopupRequestSchema,
  'topUpDemoPlayer.200': PlayerTopupResultSchema,
  ...errors('topUpDemoPlayer', ['400', '404']),
  'getDemoWallet.200': BalanceSchema,
  ...errors('getDemoWallet', ['404']),
  'listDemoBets.200': DemoBetSchema.array(),
  ...errors('listDemoBets', ['404']),
};
