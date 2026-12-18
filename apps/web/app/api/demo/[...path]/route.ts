import {
  handleBets,
  handleMatch,
  handleMatches,
  handleSession,
  handleSignOut,
  handleWallet,
} from '../../../../lib/player/handlers';
import { runPlayerAction, type PlayerHandler } from '../../../../lib/player/routes';
import type { RouteContext } from '../../../../lib/proxy-route';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Actions = Readonly<Record<string, PlayerHandler>>;

/**
 * Player demo BFF (T40b H1, D913): a new match, the session (created on the first visit), the
 * session player's wallet and latest bets, and sign out (T41b). Listing or creating players and finishing matches are server-side only.
 */
const READS: Actions = {
  bets: handleBets,
  match: handleMatch,
  matches: handleMatches,
  wallet: handleWallet,
};
const WRITES: Actions = { session: handleSession, signout: handleSignOut };

function pick(actions: Actions, path: readonly string[]): PlayerHandler | undefined {
  const [action, ...rest] = path;
  if (action === undefined || rest.length > 0 || !Object.hasOwn(actions, action)) return undefined;
  return actions[action];
}

export async function GET(
  request: Request,
  context: RouteContext<{ path: string[] }>,
): Promise<Response> {
  return runPlayerAction(request, pick(READS, (await context.params).path));
}

export async function POST(
  request: Request,
  context: RouteContext<{ path: string[] }>,
): Promise<Response> {
  return runPlayerAction(request, pick(WRITES, (await context.params).path));
}
