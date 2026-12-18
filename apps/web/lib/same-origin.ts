import { errorResponse } from './error-response';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const ALLOWED_FETCH_SITES = new Set(['same-origin', 'none']);

/**
 * True when a state-changing request comes from another site (T40b L1, D913). Browsers send
 * `Sec-Fetch-Site`; older ones only `Origin`, compared with the host the request was addressed to.
 * A request with neither is not from a browser page (curl, the tests), so there is no CSRF to stop.
 */
export function isCrossSiteRequest(request: Request): boolean {
  if (SAFE_METHODS.has(request.method)) return false;
  const site = request.headers.get('sec-fetch-site');
  if (site !== null) return !ALLOWED_FETCH_SITES.has(site);
  const origin = request.headers.get('origin');
  if (origin === null) return false;
  const host = request.headers.get('host');
  try {
    return host === null || new URL(origin).host !== host;
  } catch {
    return true;
  }
}

/** The contract error body for a refused cross-site call. */
export function crossSiteResponse(): Response {
  return errorResponse(403, 'FORBIDDEN', 'cross-site request refused');
}
