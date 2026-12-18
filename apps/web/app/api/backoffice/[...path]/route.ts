import { createCatchAllHandler } from '../../../../lib/proxy-route';

export const dynamic = 'force-dynamic';

/** Operator BFF: relays to `/v1/backoffice/*` with the operator's session cookie only. */
const handler = createCatchAllHandler({ upstreamPrefix: '/v1/backoffice', auth: 'operator' });

export { handler as GET, handler as POST, handler as PUT, handler as DELETE };
