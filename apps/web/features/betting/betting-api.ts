import {
  BalanceSchema,
  DemoMatchSchema,
  ErrorSchema,
  type Balance,
  type DemoMatch,
} from 'contracts';
import { z } from 'zod';
import {
  PlaceBetResponseSchema,
  SessionPlayerSchema,
  SettleMatchResponseSchema,
  type PlaceBetRequest,
  type PlaceBetResponse,
  type SessionPlayer,
  type SettleMatchRequest,
  type SettleMatchResponse,
} from './bff-schemas';

/** A non-2xx answer of the BFF; `code` is the contract error code. */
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
  if (!response.ok) {
    const errorPayload: unknown = await response.json().catch(() => null);
    const parsed = ErrorSchema.safeParse(errorPayload);
    throw new ApiFailure(response.status, parsed.success ? parsed.data.code : 'INTERNAL');
  }
  const payload: unknown = await response.json().catch(() => null);
  return schema.parse(payload);
}

/**
 * The player BFF (D913). The browser names a match, a stake and picks; the server knows the player
 * (session cookie), the odds (the match) and the results. It never sends a player id or a payout.
 */
export const bettingApi = {
  /** A new match, or the one the id names (the id derives the whole match, so a reload shows the same one). */
  getMatch: (matchId?: string): Promise<DemoMatch> =>
    call(
      matchId === undefined
        ? '/api/demo/match'
        : `/api/demo/match?matchId=${encodeURIComponent(matchId)}`,
      DemoMatchSchema,
    ),
  /**
   * The catalogue of the list page: the BFF list route when it exists. A 404 means the BFF does not
   * serve the list yet (T47), and the page shows the one demo match; any other failure is real.
   */
  getMatches: async (): Promise<DemoMatch[]> => {
    try {
      return await call('/api/demo/matches', z.array(DemoMatchSchema));
    } catch (error) {
      if (error instanceof ApiFailure && error.status === 404) return [await bettingApi.getMatch()];
      throw error;
    }
  },
  /** The legacy anonymous demo player (removed with lane A's T55; only the transitional fallback uses it). */
  startSession: (): Promise<SessionPlayer> => call('/api/demo/session', SessionPlayerSchema, {}),
  getWallet: (): Promise<Balance> => call('/api/demo/wallet', BalanceSchema),
  placeBet: (request: PlaceBetRequest): Promise<PlaceBetResponse> =>
    call('/api/wallet/bet', PlaceBetResponseSchema, request),
  settleMatch: (request: SettleMatchRequest): Promise<SettleMatchResponse> =>
    call('/api/wallet/settle', SettleMatchResponseSchema, request),
};
