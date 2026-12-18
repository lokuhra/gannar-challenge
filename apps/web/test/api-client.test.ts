import { describe, expect, it, vi } from 'vitest';
import { OperatorSchema } from 'contracts';
import { ApiError, createApiClient } from '../lib/api-client';

const settings = { apiBaseUrl: 'http://api:3000', providerApiKey: 'provider-key-123456' };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('createApiClient', () => {
  it('parses a response with the contract schema', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(json({ username: 'ana', role: 'operator' })));
    const client = createApiClient(settings, fetchMock);
    const operator = await client.get('/v1/backoffice/auth/me', OperatorSchema, {
      auth: { kind: 'operator', cookie: '__Host-bo_session=abc' },
    });
    expect(operator).toEqual({ username: 'ana', role: 'operator' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://api:3000/v1/backoffice/auth/me');
    expect(new Headers(init.headers).get('cookie')).toBe('__Host-bo_session=abc');
    expect(new Headers(init.headers).get('x-provider-key')).toBeNull();
  });

  it('sends the provider key only for provider calls', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(json({ username: 'ana', role: 'viewer' })));
    const client = createApiClient(settings, fetchMock);
    await client.get('/v1/demo/x', OperatorSchema, { auth: { kind: 'provider' } });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).get('x-provider-key')).toBe(settings.providerApiKey);
  });

  it('throws ApiError with the status on a non-2xx answer', async () => {
    const client = createApiClient(settings, () =>
      Promise.resolve(json({ code: 'UNAUTHORIZED' }, 401)),
    );
    await expect(client.get('/v1/backoffice/auth/me', OperatorSchema)).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
    });
    await expect(client.get('/v1/backoffice/auth/me', OperatorSchema)).rejects.toBeInstanceOf(
      ApiError,
    );
  });

  it('rejects a body that breaks the contract', async () => {
    const client = createApiClient(settings, () => Promise.resolve(json({ username: 1 })));
    await expect(client.get('/v1/backoffice/auth/me', OperatorSchema)).rejects.toThrow();
  });
});
