import { describe, expect, it, vi } from 'vitest';
import { createAuthenticator } from '../../features/simulation/authenticate';
import { OPERATOR_SESSION_COOKIE } from '../../lib/constants';

const SETTINGS = { apiBaseUrl: 'http://api:3000', providerApiKey: 'k'.repeat(20) };
const COOKIE = `${OPERATOR_SESSION_COOKIE}=abc`;

function request(cookie?: string): Request {
  return new Request('http://web/api/simulation', cookie ? { headers: { cookie } } : {});
}

describe('createAuthenticator', () => {
  it('returns nobody without a session cookie and never calls the API', async () => {
    const fetchImpl = vi.fn();
    const user = await createAuthenticator(SETTINGS, fetchImpl)(request('other=1'));
    expect(user).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('asks the API with only the session cookie and returns the operator it names', async () => {
    const fetchImpl = vi.fn(() =>
      Promise.resolve(Response.json({ username: 'op', role: 'operator' })),
    );
    const user = await createAuthenticator(SETTINGS, fetchImpl)(request(`x=1; ${COOKIE}`));
    expect(user).toEqual({ username: 'op', role: 'operator' });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://api:3000/v1/backoffice/auth/me');
    expect((init.headers as Record<string, string>).cookie).toBe(COOKIE);
  });

  it('returns nobody when the API refuses, fails or answers something unexpected', async () => {
    const refused = vi.fn(() => Promise.resolve(new Response(null, { status: 401 })));
    expect(await createAuthenticator(SETTINGS, refused)(request(COOKIE))).toBeNull();
    const down = vi.fn(() => Promise.reject(new Error('ECONNREFUSED')));
    expect(await createAuthenticator(SETTINGS, down)(request(COOKIE))).toBeNull();
    const odd = vi.fn(() => Promise.resolve(Response.json({ role: 'root' })));
    expect(await createAuthenticator(SETTINGS, odd)(request(COOKIE))).toBeNull();
  });
});
