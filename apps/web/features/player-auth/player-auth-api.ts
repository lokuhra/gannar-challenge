import { BalanceSchema, ErrorSchema } from 'contracts';
import { z } from 'zod';
import { ApiFailure, bettingApi } from '../betting/betting-api';

/** `GET /api/player/me` and `POST /api/player/login` answer this (T55, lane A). */
const PlayerMeSchema = z.object({ username: z.string(), balance: BalanceSchema });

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

/**
 * Transitional (D924): until lane A's `/api/player/*` routes are merged the BFF answers 404 and the old anonymous
 * demo player keeps the front working. Delete the two fallbacks below after the merge.
 */
async function legacySession(): Promise<PlayerSession> {
  const player = await bettingApi.startSession();
  return { displayName: player.displayName, balance: player.balance };
}

export const playerAuthApi = {
  /** The signed-in player, or `null` when there is no session (401). */
  me: async (): Promise<PlayerSession | null> => {
    const response = await fetch('/api/player/me', { cache: 'no-store' });
    if (response.status === 401) return null;
    if (response.status === 404) return legacySession();
    if (!response.ok) throw await failure(response);
    return asSession(PlayerMeSchema.parse(await response.json()));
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
    let response = await fetch('/api/player/logout', { method: 'POST' });
    if (response.status === 404) response = await fetch('/api/demo/signout', { method: 'POST' });
    if (!response.ok) throw await failure(response);
  },
};
