import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  LoginRateLimiter,
  MAX_ATTEMPTS_PER_CLIENT,
  MAX_FAILURES_PER_ACCOUNT,
  RATE_WINDOW_MS,
} from '../../src/backoffice/auth/login-rate-limiter';
import { useTestDatabase } from '../db/test-database';
import { startApi } from '../idempotency/http-app';
import { call, DEMO_OPERATOR, DEMO_VIEWER, expectError } from './backoffice-helpers';

// T12: login is rate limited (conventions/05): failures per client and account, attempts per client.
const db = useTestDatabase();
let app: NestFastifyApplication;

beforeAll(async () => {
  app = await startApi(db.url);
}, 60_000);

afterAll(async () => {
  await app.close();
});

describe('POST /v1/backoffice/auth/login rate limit', () => {
  it('after the allowed failures even the right password is answered 429 with Retry-After', async () => {
    for (let attempt = 0; attempt < MAX_FAILURES_PER_ACCOUNT; attempt += 1) {
      const answer = await call(app, 'POST', '/v1/backoffice/auth/login', {
        body: { username: 'operator', password: `wrong-${String(attempt)}` },
      });
      expectError(answer, 401, 'UNAUTHORIZED');
    }
    const blocked = await call(app, 'POST', '/v1/backoffice/auth/login', { body: DEMO_OPERATOR });
    expectError(blocked, 429, 'RATE_LIMITED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(blocked.headers['set-cookie']).toBeUndefined();
  });

  it('another account from the same client is not locked by those failures', async () => {
    const answer = await call(app, 'POST', '/v1/backoffice/auth/login', { body: DEMO_VIEWER });
    expect(answer.status).toBe(200);
  });
});

describe('LoginRateLimiter', () => {
  function limiterAt(start: number): { limiter: LoginRateLimiter; advance: (ms: number) => void } {
    let now = start;
    return {
      limiter: new LoginRateLimiter(() => now),
      advance: (ms) => {
        now += ms;
      },
    };
  }

  it('blocks an account on one client after the allowed failures, until the window passes', () => {
    const { limiter, advance } = limiterAt(1_000);
    for (let failure = 0; failure < MAX_FAILURES_PER_ACCOUNT; failure += 1) {
      expect(limiter.check('10.0.0.1', 'operator')).toEqual({ isAllowed: true });
      limiter.recordAttempt('10.0.0.1');
      limiter.recordFailure('10.0.0.1', 'operator');
    }
    const blocked = limiter.check('10.0.0.1', 'operator');
    expect(blocked.isAllowed).toBe(false);
    expect(limiter.check('10.0.0.2', 'operator')).toEqual({ isAllowed: true });

    advance(RATE_WINDOW_MS);
    expect(limiter.check('10.0.0.1', 'operator')).toEqual({ isAllowed: true });
  });

  it('a success clears the failures of that account and client', () => {
    const { limiter } = limiterAt(0);
    for (let failure = 0; failure < MAX_FAILURES_PER_ACCOUNT - 1; failure += 1) {
      limiter.recordFailure('10.0.0.1', 'operator');
    }
    limiter.recordSuccess('10.0.0.1', 'operator');
    limiter.recordFailure('10.0.0.1', 'operator');
    expect(limiter.check('10.0.0.1', 'operator')).toEqual({ isAllowed: true });
  });

  it('caps the attempts of one client over every account name', () => {
    const { limiter } = limiterAt(0);
    for (let attempt = 0; attempt < MAX_ATTEMPTS_PER_CLIENT; attempt += 1) {
      expect(limiter.check('10.0.0.9', `user${String(attempt)}`).isAllowed).toBe(true);
      limiter.recordAttempt('10.0.0.9');
    }
    const blocked = limiter.check('10.0.0.9', 'someone-else');
    expect(blocked.isAllowed).toBe(false);
    if (!blocked.isAllowed) expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('account names are compared case-insensitively', () => {
    const { limiter } = limiterAt(0);
    for (let failure = 0; failure < MAX_FAILURES_PER_ACCOUNT; failure += 1) {
      limiter.recordFailure('10.0.0.1', 'Operator');
    }
    expect(limiter.check('10.0.0.1', 'OPERATOR').isAllowed).toBe(false);
  });
});
