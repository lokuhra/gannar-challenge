import {
  handleLogin,
  handleLogout,
  handleLogoutAll,
  handleMe,
  handleTopup,
} from '../../../../lib/player/handlers';
import { runPlayerAction, type PlayerHandler } from '../../../../lib/player/routes';
import type { RouteContext } from '../../../../lib/proxy-route';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Actions = Readonly<Record<string, PlayerHandler>>;

/**
 * Player session BFF (T55, D924): log in as one of the fixed demo accounts, read the session, log out.
 * There is no sign-up. Unknown actions are 404 (deny by default).
 */
const READS: Actions = { me: handleMe };
const WRITES: Actions = {
  login: handleLogin,
  logout: handleLogout,
  'logout-all': handleLogoutAll,
  topup: handleTopup,
};

const pick = (actions: Actions, action: string): PlayerHandler | undefined =>
  Object.hasOwn(actions, action) ? actions[action] : undefined;

export async function GET(
  request: Request,
  context: RouteContext<{ action: string }>,
): Promise<Response> {
  return runPlayerAction(request, pick(READS, (await context.params).action));
}

export async function POST(
  request: Request,
  context: RouteContext<{ action: string }>,
): Promise<Response> {
  return runPlayerAction(request, pick(WRITES, (await context.params).action));
}
