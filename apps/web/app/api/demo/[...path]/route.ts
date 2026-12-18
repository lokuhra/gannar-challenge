import { createCatchAllHandler } from '../../../../lib/proxy-route';

export const dynamic = 'force-dynamic';

/** Demo data BFF (match, players, wallet reads): the provider key is added server-side. */
const handler = createCatchAllHandler({ upstreamPrefix: '/v1/demo', auth: 'provider' });

export { handler as GET, handler as POST };
