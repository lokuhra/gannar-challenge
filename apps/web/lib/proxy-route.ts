import { forwardRequest } from './bff';
import { getServerSettings } from './env';
import { crossSiteResponse, isCrossSiteRequest } from './same-origin';

/** Next 16 passes route params as a promise. */
export interface RouteContext<Params> {
  params: Promise<Params>;
}

const SAFE_SEGMENT = /^[A-Za-z0-9_-]+$/;

/** Only plain path segments reach the API: no dots, slashes or encoded traversal. */
export function safeJoin(segments: readonly string[]): string | null {
  return segments.length > 0 && segments.every((segment) => SAFE_SEGMENT.test(segment))
    ? segments.join('/')
    : null;
}

export function notFound(): Response {
  return new Response(null, { status: 404 });
}

/**
 * Builds a handler that relays `/api/<prefix>/<path>` to `<upstreamPrefix>/<path>` on the API. A
 * cross-site write is refused before it reaches the API (T40b L1, D913).
 */
export function createCatchAllHandler(options: {
  upstreamPrefix: string;
  auth: 'operator' | 'provider';
}): (request: Request, context: RouteContext<{ path: string[] }>) => Promise<Response> {
  return async (request, context) => {
    if (isCrossSiteRequest(request)) return crossSiteResponse();
    const { path } = await context.params;
    const joined = safeJoin(path);
    if (joined === null) return notFound();
    return forwardRequest(request, {
      upstreamPath: `${options.upstreamPrefix}/${joined}`,
      auth: options.auth,
      settings: getServerSettings(),
    });
  };
}
