import {
  BalanceSchema,
  DemoMatchListSchema,
  DemoMatchSchema,
  ErrorSchema,
  type Balance,
  type DemoMatch,
} from 'contracts';
import { z } from 'zod';
import { receivedAt } from '../sportsbook/clock-sync';
import {
  PlaceBetResponseSchema,
  SettleMatchResponseSchema,
  type PlaceBetRequest,
  type PlaceBetResponse,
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

/** Notes when a state arrived, the point the live clock counts from (T100). */
function arrived(match: DemoMatch): DemoMatch {
  receivedAt(match.asOf);
  return match;
}

/**
 * The player BFF (D913). The browser names a match, a stake and picks with the price it shows; the server knows
 * the player (session cookie), the offer (the match) and the results. It never sends a player id or a payout.
 */
export const bettingApi = {
  /** A new match, or the one the id names (the id derives the whole match, so a reload shows the same one). */
  getMatch: (matchId?: string): Promise<DemoMatch> =>
    call(
      matchId === undefined
        ? '/api/demo/match'
        : `/api/demo/match?matchId=${encodeURIComponent(matchId)}`,
      DemoMatchSchema,
    ).then(arrived),
  /** The seeded catalogue of the list page (`GET /v1/demo/matches`, T47). */
  getMatches: (): Promise<DemoMatch[]> =>
    call('/api/demo/matches', DemoMatchListSchema).then((matches) => matches.map(arrived)),
  getWallet: (): Promise<Balance> => call('/api/demo/wallet', BalanceSchema),
  placeBet: (request: PlaceBetRequest): Promise<PlaceBetResponse> =>
    call('/api/wallet/bet', PlaceBetResponseSchema, request),
  settleMatch: (request: SettleMatchRequest): Promise<SettleMatchResponse> =>
    call('/api/wallet/settle', SettleMatchResponseSchema, request),
};
