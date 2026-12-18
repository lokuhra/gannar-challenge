import { describe, expect, it, vi } from 'vitest';
import { forwardRequest } from '../lib/bff';

const settings = { apiBaseUrl: 'http://api:3000', providerApiKey: 'provider-key-123456' };

describe('forwardRequest', () => {
  it('forwards the operator session cookie and never the provider key to the browser', async () => {
    const upstream = vi.fn(() =>
      Promise.resolve(
        new Response('{"ok":true}', {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'set-cookie': '__Host-bo_session=new; Path=/; HttpOnly; Secure; SameSite=Strict',
            'x-provider-key': 'leak',
          },
        }),
      ),
    );
    const response = await forwardRequest(
      new Request('http://localhost/api/backoffice/players?level=HIGH', {
        headers: { cookie: '__Host-bo_session=abc; other=1' },
      }),
      { upstreamPath: '/v1/backoffice/players', auth: 'operator', settings, fetchImpl: upstream },
    );
    const [url, init] = upstream.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://api:3000/v1/backoffice/players?level=HIGH');
    const sent = new Headers(init.headers);
    expect(sent.get('cookie')).toBe('__Host-bo_session=abc');
    expect(sent.get('x-provider-key')).toBeNull();
    expect(response.headers.get('set-cookie')).toContain('__Host-bo_session=new');
    expect(response.headers.get('x-provider-key')).toBeNull();
    expect(response.status).toBe(200);
  });

  it('adds the provider key on provider calls and drops the browser cookie', async () => {
    const upstream = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
    await forwardRequest(
      new Request('http://localhost/api/wallet/reserve', {
        method: 'POST',
        headers: { cookie: '__Host-bo_session=abc', 'content-type': 'application/json' },
        body: '{"a":1}',
      }),
      { upstreamPath: '/v1/wallet/reserve', auth: 'provider', settings, fetchImpl: upstream },
    );
    const [, init] = upstream.mock.calls[0] as unknown as [string, RequestInit];
    const sent = new Headers(init.headers);
    expect(sent.get('x-provider-key')).toBe(settings.providerApiKey);
    expect(sent.get('cookie')).toBeNull();
    expect(init.method).toBe('POST');
  });

  it('answers 502 when the API is unreachable', async () => {
    const response = await forwardRequest(new Request('http://localhost/api/demo/match'), {
      upstreamPath: '/v1/demo/match',
      auth: 'provider',
      settings,
      fetchImpl: () => Promise.reject(new Error('ECONNREFUSED')),
    });
    expect(response.status).toBe(502);
  });
});
