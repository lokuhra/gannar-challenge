import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MAX_FAILURES_PER_ACCOUNT } from '../../src/backoffice/auth/login-rate-limiter';
import { useTestDatabase } from '../db/test-database';
import { DEMO_OPERATOR } from '../backoffice/backoffice-helpers';
import { startObsApp } from './obs-app';

// D112 (T13): the API trusts X-Forwarded-For only from configured internal proxies, and the login
// rate limit is keyed on the real client address.
const db = useTestDatabase();
let untrusting: NestFastifyApplication;
let behindProxy: NestFastifyApplication;

const PROXY = '10.0.0.5';
const OUTSIDER = '203.0.113.50';

beforeAll(async () => {
  untrusting = await startObsApp(db.url);
  behindProxy = await startObsApp(db.url, {
    env: { TRUSTED_PROXIES: '10.0.0.0/8, 192.168.0.0/16' },
  });
}, 60_000);

// The two apps share one database and so, since T40a (D125), the login counters: every test starts
// with clean ones, as it did when each app counted in its own memory.
beforeEach(async () => {
  await db.pool.query('DELETE FROM login_rate_windows');
});

afterAll(async () => {
  await untrusting.close();
  await behindProxy.close();
});

async function login(
  app: NestFastifyApplication,
  peer: string,
  forwardedFor: string | null,
  password: string,
): Promise<number> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (forwardedFor !== null) headers['x-forwarded-for'] = forwardedFor;
  const response = await app.inject({
    method: 'POST',
    url: '/v1/backoffice/auth/login',
    headers,
    remoteAddress: peer,
    payload: JSON.stringify({ username: DEMO_OPERATOR.username, password }),
  });
  return response.statusCode;
}

describe('client IP and trusted proxies', () => {
  it('ignores a spoofed X-Forwarded-For from an untrusted peer: rotating it does not reset the limit', async () => {
    for (let attempt = 0; attempt < MAX_FAILURES_PER_ACCOUNT; attempt += 1) {
      expect(await login(untrusting, OUTSIDER, `198.51.100.${String(attempt + 1)}`, 'wrong')).toBe(
        401,
      );
    }
    expect(await login(untrusting, OUTSIDER, '198.51.100.99', DEMO_OPERATOR.password)).toBe(429);
  });

  it('trusts no proxy by default: even a private peer cannot forward an address', async () => {
    for (let attempt = 0; attempt < MAX_FAILURES_PER_ACCOUNT; attempt += 1) {
      expect(await login(untrusting, PROXY, `198.51.100.${String(attempt + 1)}`, 'wrong')).toBe(
        401,
      );
    }
    expect(await login(untrusting, PROXY, '198.51.100.200', DEMO_OPERATOR.password)).toBe(429);
  });

  it('with the proxy trusted, the limit is per forwarded client, not per proxy', async () => {
    for (let attempt = 0; attempt < MAX_FAILURES_PER_ACCOUNT; attempt += 1) {
      expect(await login(behindProxy, PROXY, '198.51.100.7', 'wrong')).toBe(401);
    }
    expect(await login(behindProxy, PROXY, '198.51.100.7', DEMO_OPERATOR.password)).toBe(429);
    // Another client behind the same proxy is not locked out.
    expect(await login(behindProxy, PROXY, '198.51.100.8', DEMO_OPERATOR.password)).toBe(200);
  });

  it('with the proxy trusted, a peer outside the trusted ranges still cannot forward an address', async () => {
    for (let attempt = 0; attempt < MAX_FAILURES_PER_ACCOUNT; attempt += 1) {
      expect(
        await login(behindProxy, OUTSIDER, `198.51.100.${String(100 + attempt)}`, 'wrong'),
      ).toBe(401);
    }
    expect(await login(behindProxy, OUTSIDER, '198.51.100.250', DEMO_OPERATOR.password)).toBe(429);
  });
});
