import {
  BalanceSchema,
  ErrorSchema,
  PlayerTopupResultSchema,
  type PlayerTopupResult,
} from 'contracts';
import { z } from 'zod';
import { ApiFailure } from '../betting/betting-api';

/** `GET /api/player/me` and `POST /api/player/login` answer this (T55). */
const PlayerMeSchema = z.object({ username: z.string(), balance: BalanceSchema });

/** `GET /api/player/me` answers a visitor with this (D952). */
const MeSchema = z.union([z.object({ authenticated: z.literal(false) }), PlayerMeSchema]);

/** The signed-in player as the front uses it. */
export interface PlayerSession {
  displayName: string;
  balance: z.infer<typeof BalanceSchema>;
}

async function failure(response: Response): Promise<ApiFailure> {
  const parsed = ErrorSchema.safeParse(await response.json().catch(() => null));
  return new ApiFailure(response.status, parsed.success ? parsed.data.code : 'INTERNAL');
}

const asSession = (me: z.infer<typeof PlayerMeSchema>): PlayerSession => ({
  displayName: me.username,
  balance: me.balance,
});

export const playerAuthApi = {
  /** The signed-in player, or `null` when there is no session. */
  me: async (): Promise<PlayerSession | null> => {
    const response = await fetch('/api/player/me', { cache: 'no-store' });
    if (!response.ok) throw await failure(response);
    const me = MeSchema.parse(await response.json());
    return 'username' in me ? asSession(me) : null;
  },
  /** Throws `ApiFailure` with the status (401 wrong user or password, 429 too many attempts). */
  login: async (credentials: { username: string; password: string }): Promise<PlayerSession> => {
    const response = await fetch('/api/player/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(credentials),
    });
    if (!response.ok) throw await failure(response);
    return asSession(PlayerMeSchema.parse(await response.json()));
  },
  logout: async (): Promise<void> => {
    const response = await fetch('/api/player/logout', { method: 'POST' });
    if (!response.ok) throw await failure(response);
  },
  /** Ends every session of the account, not only this browser's (T55a). */
  logoutEverywhere: async (): Promise<void> => {
    const response = await fetch('/api/player/logout-all', { method: 'POST' });
    if (!response.ok) throw await failure(response);
  },
  /** "Reset demo balance": the server tops the wallet up to 1,000.00 when it is under 500.00 (T55a). */
  topup: async (): Promise<PlayerTopupResult> => {
    const response = await fetch('/api/player/topup', { method: 'POST' });
    if (!response.ok) throw await failure(response);
    return PlayerTopupResultSchema.parse(await response.json());
  },
};
