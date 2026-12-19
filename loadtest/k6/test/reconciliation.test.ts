import { describe, expect, it } from 'vitest';
import { fetchReconciliation } from '../src/reconciliation.ts';

const clean = {
  status: 'OK',
  walletsChecked: 3,
  mismatches: 0,
  negativeBalances: 0,
  exposureBreaches: 0,
};
const operator = { user: 'operator', password: 'secret' };

interface Call {
  url: string;
  headers: Record<string, string>;
}

/** A site that answers the operator routes only under `base`; everything else is a bare 404. */
function site(base: string, calls: Call[]): typeof fetch {
  return (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    if (url === `${base}/auth/login`) {
      return Promise.resolve(
        new Response('{}', { headers: { 'set-cookie': '__Host-bo_session=s1; Path=/; Secure' } }),
      );
    }
    if (url === `${base}/reconciliation`) return Promise.resolve(Response.json(clean));
    return Promise.resolve(new Response('', { status: 404 }));
  };
}

describe('fetchReconciliation', () => {
  it('logs in and reads the report on the API itself (local stack)', async () => {
    const calls: Call[] = [];
    const result = await fetchReconciliation(
      { apiUrl: 'http://127.0.0.1:8080', ...operator },
      site('http://127.0.0.1:8080/v1/backoffice', calls),
    );
    expect(result).toEqual(clean);
    expect(calls[1]?.headers['cookie']).toBe('__Host-bo_session=s1');
  });

  it('goes through the back office host of a deployed site, with its origin', async () => {
    const calls: Call[] = [];
    const result = await fetchReconciliation(
      { apiUrl: 'https://play.test', backofficeUrl: 'https://bo.test/', ...operator },
      site('https://bo.test/api/backoffice', calls),
    );
    expect(result).toEqual(clean);
    expect(calls.map((call) => call.headers['origin'])).toEqual([
      'https://bo.test',
      'https://bo.test',
    ]);
    expect(calls.every((call) => call.url.startsWith('https://bo.test/'))).toBe(true);
  });

  it('is unreadable on a host that does not serve the operator API', async () => {
    const result = await fetchReconciliation(
      { apiUrl: 'https://play.test', ...operator },
      site('https://bo.test/api/backoffice', []),
    );
    expect(result).toBeNull();
  });
});
