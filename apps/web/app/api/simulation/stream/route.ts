import { getSimulationHandlers } from '../../../../features/simulation/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = (request: Request): Promise<Response> => getSimulationHandlers().stream(request);
