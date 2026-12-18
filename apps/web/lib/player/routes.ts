import { getPlayerJwtSecret, getServerSettings, getSessionSecret } from '../env';
import { errorResponse } from '../error-response';
import { notFound } from '../proxy-route';
import { crossSiteResponse, isCrossSiteRequest } from '../same-origin';
import type { PlayerDeps } from './handlers';
import { loginWait, rateLimited } from './limits';

export type PlayerHandler = (request: Request, deps: PlayerDeps) => Promise<Response>;

/**
 * Runs one player BFF action (T40b, D913): per-IP rate limit, cross-site refusal on writes (L1), then
 * the handler with the server settings. Unknown actions are 404 (deny by default). Missing settings in
 * production (no session or JWT secret) answer 500 instead of signing with a known key.
 */
export async function runPlayerAction(
  request: Request,
  handler: PlayerHandler | undefined,
): Promise<Response> {
  if (handler === undefined) return notFound();
  const limited = rateLimited(request);
  if (limited) return limited;
  if (isCrossSiteRequest(request)) return crossSiteResponse();
  let deps: PlayerDeps;
  try {
    deps = {
      settings: getServerSettings(),
      secret: getSessionSecret(),
      jwtSecret: getPlayerJwtSecret(),
      loginWait,
    };
  } catch {
    return errorResponse(500, 'INTERNAL', 'the player service is not configured');
  }
  return handler(request, deps);
}
