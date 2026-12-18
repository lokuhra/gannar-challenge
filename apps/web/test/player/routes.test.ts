// @vitest-environment node
import { describe, expect, it } from 'vitest';
import * as demoRoute from '../../app/api/demo/[...path]/route';
import * as playerRoute from '../../app/api/player/[action]/route';
import * as walletRoute from '../../app/api/wallet/[action]/route';

const WEB = 'http://web.test';

function demo(method: 'GET', path: string[]): Promise<Response> {
  const request = new Request(`${WEB}/api/demo/${path.join('/')}`, { method });
  return demoRoute.GET(request, { params: Promise.resolve({ path }) });
}

function player(
  method: 'GET' | 'POST',
  action: string,
  headers: Record<string, string> = {},
): Promise<Response> {
  const request = new Request(`${WEB}/api/player/${action}`, {
    method,
    headers,
    ...(method === 'POST' ? { body: '{}' } : {}),
  });
  const handler = method === 'GET' ? playerRoute.GET : playerRoute.POST;
  return handler(request, { params: Promise.resolve({ action }) });
}

function wallet(action: string, headers: Record<string, string> = {}): Promise<Response> {
  const request = new Request(`${WEB}/api/wallet/${action}`, {
    method: 'POST',
    headers,
    body: '{}',
  });
  return walletRoute.POST(request, { params: Promise.resolve({ action }) });
}

describe('player BFF routes (T40b H1, deny by default)', () => {
  it('no longer relays raw wallet operations', async () => {
    for (const action of ['reserve', 'debit', 'cancel', 'constructor', '__proto__']) {
      expect((await wallet(action)).status).toBe(404);
    }
  });

  it('does not list or create players, nor finish matches, from the browser', async () => {
    expect((await demo('GET', ['players'])).status).toBe(404);
    expect((await demo('GET', ['players', 'p-1', 'wallet'])).status).toBe(404);
    expect((await demo('GET', ['matches', 'E-1', 'results'])).status).toBe(404);
    // anonymous session creation is gone (T55): sessions come only from a login
    expect((await demo('GET', ['session'])).status).toBe(404);
    expect((await demo('GET', ['signout'])).status).toBe(404);
    expect(demoRoute).not.toHaveProperty('POST');
  });

  it('refuses a cross-site login or logout, and knows only me, login and logout (T55)', async () => {
    for (const action of ['login', 'logout']) {
      const response = await player('POST', action, { 'sec-fetch-site': 'cross-site' });
      expect(response.status).toBe(403);
    }
    expect((await player('POST', 'me')).status).toBe(404);
    expect((await player('GET', 'login')).status).toBe(404);
    expect((await player('POST', 'register')).status).toBe(404);
    expect((await player('POST', 'signup')).status).toBe(404);
    expect((await player('POST', 'constructor')).status).toBe(404);
  });

  it('refuses a cross-site write before doing anything (L1)', async () => {
    const response = await wallet('bet', { 'sec-fetch-site': 'cross-site' });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'FORBIDDEN' });
  });

  it('answers 429 with Retry-After once an address spends its budget', async () => {
    const headers = { 'x-forwarded-for': '198.51.100.77', 'sec-fetch-site': 'cross-site' };
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 301; attempt++)
      statuses.push((await wallet('bet', headers)).status);
    expect(statuses.slice(0, 300).every((status) => status === 403)).toBe(true);
    const limited = await wallet('bet', headers);
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
  });
});
