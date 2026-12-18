import { forwardRequest } from '../../../../lib/bff';
import { getServerSettings } from '../../../../lib/env';
import { notFound, type RouteContext } from '../../../../lib/proxy-route';

export const dynamic = 'force-dynamic';

const WALLET_ACTIONS = new Set(['reserve', 'debit', 'settle', 'cancel']);

/** Provider flow BFF: the browser never sees the provider key. Only the four wallet operations pass. */
export async function POST(
  request: Request,
  context: RouteContext<{ action: string }>,
): Promise<Response> {
  const { action } = await context.params;
  if (!WALLET_ACTIONS.has(action)) return notFound();
  return forwardRequest(request, {
    upstreamPath: `/v1/wallet/${action}`,
    auth: 'provider',
    settings: getServerSettings(),
  });
}
