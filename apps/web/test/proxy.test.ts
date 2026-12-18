import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { proxy } from '../proxy';

const PLAY = 'gannar.sealwise.org';
const BACKOFFICE = 'gannar-backoffice.sealwise.org';

function request(host: string, path: string): NextRequest {
  return new NextRequest(`https://${host}${path}`, { headers: { host } });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('proxy with two hosts', () => {
  const split = (): void => {
    vi.stubEnv('PLAY_HOST', PLAY);
    vi.stubEnv('BACKOFFICE_HOST', BACKOFFICE);
  };

  it('answers a bare 404 (no redirect) for a back office route on the play host', () => {
    split();
    const response = proxy(request(PLAY, '/backoffice/players'));
    expect(response.status).toBe(404);
    expect(response.headers.get('location')).toBeNull();
  });

  it('answers 404 for a player route on the back office host and for an unknown host', () => {
    split();
    expect(proxy(request(BACKOFFICE, '/api/wallet/bet')).status).toBe(404);
    expect(proxy(request('evil.example.com', '/')).status).toBe(404);
  });

  it('redirects / on the back office host to /backoffice', () => {
    split();
    const response = proxy(request(BACKOFFICE, '/'));
    expect(response.status).toBe(307);
    expect(new URL(response.headers.get('location') ?? '').pathname).toBe('/backoffice');
  });

  it('still serves the player front with the CSP on the play host', () => {
    split();
    const response = proxy(request(PLAY, '/'));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-security-policy')).toContain('nonce-');
  });
});

describe('proxy with one host (variables unset)', () => {
  it('serves both the player front and the back office guard as before', () => {
    expect(proxy(request('localhost:3000', '/')).status).toBe(200);
    expect(proxy(request('localhost:3000', '/backoffice')).status).toBe(307);
  });
});
