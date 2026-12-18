import { BACKOFFICE_PATH, LOGIN_PATH } from './constants';

export type RouteDecision = { action: 'next' } | { action: 'redirect'; to: string };

function isBackoffice(pathname: string): boolean {
  return pathname === BACKOFFICE_PATH || pathname.startsWith(`${BACKOFFICE_PATH}/`);
}

/**
 * Presence-only guard for the /backoffice pages. It saves a round trip; the real authorization
 * is the API's (every BFF call carries the cookie and the API answers 401/403, deny by default).
 */
export function decideRoute(input: { pathname: string; hasSession: boolean }): RouteDecision {
  const { pathname, hasSession } = input;
  if (!isBackoffice(pathname)) return { action: 'next' };
  if (pathname === LOGIN_PATH) {
    return hasSession ? { action: 'redirect', to: BACKOFFICE_PATH } : { action: 'next' };
  }
  return hasSession ? { action: 'next' } : { action: 'redirect', to: LOGIN_PATH };
}
