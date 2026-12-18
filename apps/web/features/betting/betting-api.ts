import {
  BalanceSchema,
  DemoMatchResultsSchema,
  DemoMatchSchema,
  DemoPlayerSchema,
  ErrorSchema,
  OperationResponseSchema,
  ReserveResponseSchema,
  type DemoMatch,
  type DemoMatchResults,
  type DemoPlayer,
  type OperationResponse,
  type ReserveRequest,
  type ReserveResponse,
  type Balance,
  type DebitRequest,
  type SettleRequest,
} from 'contracts';
import { z } from 'zod';

/** A non-2xx answer of the API (through the BFF); `code` is the contract error code. */
export class ApiFailure extends Error {
  override readonly name = 'ApiFailure';
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`API answered ${String(status)} ${code}`);
  }
}

async function call<S extends z.ZodType>(
  path: string,
  schema: S,
  body?: unknown,
): Promise<z.infer<S>> {
  const init: RequestInit =
    body === undefined
      ? { cache: 'no-store' }
      : {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        };
  const response = await fetch(path, init);
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = ErrorSchema.safeParse(payload);
    throw new ApiFailure(response.status, parsed.success ? parsed.data.code : 'INTERNAL');
  }
  return schema.parse(payload);
}

export const bettingApi = {
  getMatch: (): Promise<DemoMatch> => call('/api/demo/match', DemoMatchSchema),
  listPlayers: (): Promise<DemoPlayer[]> => call('/api/demo/players', z.array(DemoPlayerSchema)),
  getWallet: (playerId: string): Promise<Balance> =>
    call(`/api/demo/players/${playerId}/wallet`, BalanceSchema),
  reserve: (request: ReserveRequest): Promise<ReserveResponse> =>
    call('/api/wallet/reserve', ReserveResponseSchema, request),
  debit: (request: DebitRequest): Promise<OperationResponse> =>
    call('/api/wallet/debit', OperationResponseSchema, request),
  settle: (request: SettleRequest): Promise<OperationResponse> =>
    call('/api/wallet/settle', OperationResponseSchema, request),
  finishMatch: (matchId: string): Promise<DemoMatchResults> =>
    call(`/api/demo/matches/${matchId}/results`, DemoMatchResultsSchema, {}),
};
