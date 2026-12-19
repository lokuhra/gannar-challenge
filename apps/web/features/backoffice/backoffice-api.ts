import {
  DecisionDetailSchema,
  ErrorSchema,
  OperatorSchema,
  OperationsViewSchema,
  OverviewSchema,
  PlayerRiskDetailSchema,
  RuleSetVersionSchema,
  DecisionSummarySchema,
  PlayerRiskSummarySchema,
  RuleChangeSchema,
  pageOf,
  type Decision,
  type DecisionDetail,
  type DecisionSummary,
  type LevelOverrideRequest,
  type Operator,
  type OperationsView,
  type Overview,
  type PlayerRiskDetail,
  type PlayerRiskSummary,
  type PlayerSort,
  type PublishRuleSetRequest,
  type ReasonCode,
  type RiskLevel,
  type RuleChange,
  type RuleSetVersion,
} from 'contracts';
import { z } from 'zod';

const BASE = '/api/backoffice';

/** A non-2xx answer of the back office API (through the BFF): contract error code plus field details. */
export class BackofficeApiError extends Error {
  override readonly name = 'BackofficeApiError';
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details: readonly { path: string; issue: string }[] = [],
  ) {
    super(`API answered ${String(status)} ${code}`);
  }
}

export interface Page<T> {
  items: T[];
  nextCursor?: string | null | undefined;
}

async function call<S extends z.ZodType>(
  path: string,
  schema: S,
  init: { method?: 'GET' | 'POST' | 'PUT'; body?: unknown } = {},
): Promise<z.infer<S>> {
  const request: RequestInit = { cache: 'no-store' };
  if (init.method) request.method = init.method;
  if (init.body !== undefined) {
    request.headers = { 'content-type': 'application/json' };
    request.body = JSON.stringify(init.body);
  }
  const response = await fetch(`${BASE}${path}`, request);
  if (!response.ok) {
    const errorPayload: unknown = await response.json().catch(() => null);
    const parsed = ErrorSchema.safeParse(errorPayload);
    throw new BackofficeApiError(
      response.status,
      parsed.success ? parsed.data.code : 'INTERNAL',
      parsed.success ? (parsed.data.details ?? []) : [],
    );
  }
  const payload: unknown = await response.json().catch(() => null);
  return schema.parse(payload);
}

/** Query string without empty values, so an unset filter never reaches the API. */
export function queryString(params: Record<string, string | boolean | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '' || value === false) continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export interface PlayerFilters {
  level?: RiskLevel | undefined;
  isRisky?: boolean | undefined;
  search?: string | undefined;
  sort?: PlayerSort | undefined;
}

export interface DecisionFilters {
  playerId?: string | undefined;
  decision?: Decision | undefined;
  reasonCode?: ReasonCode | undefined;
  from?: string | undefined;
  to?: string | undefined;
}

export const backofficeApi = {
  me: (): Promise<Operator> => call('/auth/me', OperatorSchema),
  overview: (): Promise<Overview> => call('/overview', OverviewSchema),
  operations: (): Promise<OperationsView> => call('/operations', OperationsViewSchema),
  listPlayers: (filters: PlayerFilters, cursor?: string): Promise<Page<PlayerRiskSummary>> =>
    call(`/players${queryString({ ...filters, cursor })}`, pageOf(PlayerRiskSummarySchema)),
  getPlayer: (playerId: string): Promise<PlayerRiskDetail> =>
    call(`/players/${encodeURIComponent(playerId)}`, PlayerRiskDetailSchema),
  setLevelOverride: (playerId: string, body: LevelOverrideRequest): Promise<PlayerRiskDetail> =>
    call(`/players/${encodeURIComponent(playerId)}/level-override`, PlayerRiskDetailSchema, {
      method: 'PUT',
      body,
    }),
  listDecisions: (filters: DecisionFilters, cursor?: string): Promise<Page<DecisionSummary>> =>
    call(`/decisions${queryString({ ...filters, cursor })}`, pageOf(DecisionSummarySchema)),
  getDecision: (decisionId: string): Promise<DecisionDetail> =>
    call(`/decisions/${encodeURIComponent(decisionId)}`, DecisionDetailSchema),
  activeRules: (): Promise<RuleSetVersion> => call('/rules/active', RuleSetVersionSchema),
  publishRules: (body: PublishRuleSetRequest): Promise<RuleSetVersion> =>
    call('/rules', RuleSetVersionSchema, { method: 'POST', body }),
  listRuleChanges: (cursor?: string): Promise<Page<RuleChange>> =>
    call(`/rules/history${queryString({ cursor })}`, pageOf(RuleChangeSchema)),
};
