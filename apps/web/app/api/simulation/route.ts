import { getSimulationHandlers } from '../../../features/simulation/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = (request: Request): Promise<Response> => getSimulationHandlers().status(request);
export const POST = (request: Request): Promise<Response> => getSimulationHandlers().start(request);
export const DELETE = (request: Request): Promise<Response> =>
  getSimulationHandlers().stop(request);
