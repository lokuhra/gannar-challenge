import { handleBet, handleSettle } from '../../../../lib/player/handlers';
import { runPlayerAction, type PlayerHandler } from '../../../../lib/player/routes';
import type { RouteContext } from '../../../../lib/proxy-route';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Player wallet BFF (T40b H1, D913): only the session's player, never a raw wallet operation. Reserve,
 * debit, settle and cancel of the provider API are not reachable from the browser.
 */
const ACTIONS: Readonly<Record<string, PlayerHandler>> = { bet: handleBet, settle: handleSettle };

export async function POST(
  request: Request,
  context: RouteContext<{ action: string }>,
): Promise<Response> {
  const { action } = await context.params;
  return runPlayerAction(request, Object.hasOwn(ACTIONS, action) ? ACTIONS[action] : undefined);
}
