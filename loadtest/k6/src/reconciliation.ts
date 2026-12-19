// How `loadtest/run.ts` reads the reconciliation report around each scenario. Host Node only, no k6 API.
import type { ReconciliationResult } from './report.ts';

export interface ReconciliationTarget {
  apiUrl: string;
  /** Back office host of a deployed site; unset on a stack whose API serves the operator routes itself. */
  backofficeUrl?: string;
  user?: string;
  password?: string;
}

/** `null` when the report could not be read (no operator login, wrong host, API down). */
export async function fetchReconciliation(
  target: ReconciliationTarget,
  send: typeof fetch = fetch,
): Promise<ReconciliationResult | null> {
  // A deployed site serves the operator API only through the back office host's BFF, which checks the origin.
  const backoffice = target.backofficeUrl?.replace(/\/+$/, '');
  const base =
    backoffice === undefined ? `${target.apiUrl}/v1/backoffice` : `${backoffice}/api/backoffice`;
  try {
    const headers: Record<string, string> = backoffice === undefined ? {} : { origin: backoffice };
    if (target.user !== undefined) {
      const login = await send(`${base}/auth/login`, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ username: target.user, password: target.password ?? '' }),
      });
      const cookie = login.headers.get('set-cookie')?.split(';')[0];
      if (!login.ok || cookie === undefined) return null;
      headers['cookie'] = cookie;
    }
    const response = await send(`${base}/reconciliation`, { headers });
    return response.ok ? ((await response.json()) as ReconciliationResult) : null;
  } catch {
    return null;
  }
}
