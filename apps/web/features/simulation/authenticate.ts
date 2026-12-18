import { OperatorSchema, type Operator } from 'contracts';
import { operatorCookie } from '../../lib/bff';
import type { ServerSettings } from '../../lib/env';

/**
 * Asks the API who owns the request's operator session (`GET /v1/backoffice/auth/me`). The API is
 * the authority: no cookie, a rejected cookie, an unreachable API or an odd answer all mean "nobody".
 */
export function createAuthenticator(
  settings: ServerSettings,
  fetchImpl: typeof fetch = fetch,
): (request: Request) => Promise<Operator | null> {
  return async (request) => {
    const cookie = operatorCookie(request);
    if (cookie === '') return null;
    try {
      const response = await fetchImpl(`${settings.apiBaseUrl}/v1/backoffice/auth/me`, {
        headers: { cookie, accept: 'application/json' },
        cache: 'no-store',
      });
      if (!response.ok) return null;
      const parsed = OperatorSchema.safeParse(await response.json().catch(() => null));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  };
}
