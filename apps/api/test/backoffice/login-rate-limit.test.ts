import type { Pool } from 'pg';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  LoginRateLimiter,
  MAX_ATTEMPTS_PER_CLIENT,
  MAX_FAILURES_PER_ACCOUNT,
  RATE_WINDOW_MS,
} from '../../src/backoffice/auth/login-rate-limiter';
import { createTestPool, useTestDatabase } from '../db/test-database';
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

describe('login rate limit across replicas (T40a, L2)', () => {
  it('failures counted by one replica block the same client on another one', async () => {
    const other = await startApi(db.url);
    try {
      for (let attempt = 0; attempt < MAX_FAILURES_PER_ACCOUNT; attempt += 1) {
        const answer = await call(other, 'POST', '/v1/backoffice/auth/login', {
          body: { username: 'viewer', password: `wrong-${String(attempt)}` },
        });
        expectError(answer, 401, 'UNAUTHORIZED');
      }
      // `app` never saw those failures in memory; it shares the counters through Postgres.
      const blocked = await call(app, 'POST', '/v1/backoffice/auth/login', {
        body: DEMO_VIEWER,
      });
      expectError(blocked, 429, 'RATE_LIMITED');
    } finally {
      await other.close();
    }
  });
});

/** Shared fixture of the limiter suites: a pool, a movable clock and two limiters ("replicas"). */
function useLimiterFixture(): {
  replicas: () => [LoginRateLimiter, LoginRateLimiter];
  advance: (ms: number) => void;
  pool: Pool;
} {
  let clock = 1_000_000;
  const pool = createTestPool(db.url, 4);
  afterAll(async () => {
    await pool.end();
  });
  beforeEach(async () => {
    clock = 1_000_000;
    await pool.query('DELETE FROM login_rate_windows');
  });
  const now = (): Date => new Date(clock);
  return {
    pool,
    advance: (ms) => {
      clock += ms;
    },
    /** Two limiters on one database stand for two replicas. */
    replicas: () => [new LoginRateLimiter(pool, now), new LoginRateLimiter(pool, now)],
  };
}

describe('LoginRateLimiter', () => {
  const { replicas, advance } = useLimiterFixture();

  it('blocks an account on one client after the allowed failures, until the window passes', async () => {
    const [limiter] = replicas();
    for (let failure = 0; failure < MAX_FAILURES_PER_ACCOUNT; failure += 1) {
      expect(await limiter.check('10.0.0.1', 'operator')).toEqual({ isAllowed: true });
      await limiter.recordAttempt('10.0.0.1');
      await limiter.recordFailure('10.0.0.1', 'operator');
    }
    expect((await limiter.check('10.0.0.1', 'operator')).isAllowed).toBe(false);
    expect(await limiter.check('10.0.0.2', 'operator')).toEqual({ isAllowed: true });

    advance(RATE_WINDOW_MS);
    expect(await limiter.check('10.0.0.1', 'operator')).toEqual({ isAllowed: true });
  });

  it('counts failures of two replicas together', async () => {
    const [first, second] = replicas();
    for (let failure = 0; failure < MAX_FAILURES_PER_ACCOUNT; failure += 1) {
      await (failure % 2 === 0 ? first : second).recordFailure('10.0.0.1', 'operator');
    }
    expect((await first.check('10.0.0.1', 'operator')).isAllowed).toBe(false);
    expect((await second.check('10.0.0.1', 'operator')).isAllowed).toBe(false);
  });

  it('does not lose concurrent increments', async () => {
    const [first, second] = replicas();
    await Promise.all(
      Array.from({ length: MAX_FAILURES_PER_ACCOUNT }, (_, index) =>
        (index % 2 === 0 ? first : second).recordFailure('10.0.0.1', 'operator'),
      ),
    );
    expect((await first.check('10.0.0.1', 'operator')).isAllowed).toBe(false);
  });
});

describe('LoginRateLimiter counters', () => {
  const { replicas, advance, pool } = useLimiterFixture();

  it('a success clears the failures of that account and client', async () => {
    const [limiter] = replicas();
    for (let failure = 0; failure < MAX_FAILURES_PER_ACCOUNT - 1; failure += 1) {
      await limiter.recordFailure('10.0.0.1', 'operator');
    }
    await limiter.recordSuccess('10.0.0.1', 'operator');
    await limiter.recordFailure('10.0.0.1', 'operator');
    expect(await limiter.check('10.0.0.1', 'operator')).toEqual({ isAllowed: true });
  });

  it('caps the attempts of one client over every account name', async () => {
    const [limiter] = replicas();
    for (let attempt = 0; attempt < MAX_ATTEMPTS_PER_CLIENT; attempt += 1) {
      expect((await limiter.check('10.0.0.9', `user${String(attempt)}`)).isAllowed).toBe(true);
      await limiter.recordAttempt('10.0.0.9');
    }
    const blocked = await limiter.check('10.0.0.9', 'someone-else');
    expect(blocked.isAllowed).toBe(false);
    if (!blocked.isAllowed) expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('account names are compared case-insensitively', async () => {
    const [limiter] = replicas();
    for (let failure = 0; failure < MAX_FAILURES_PER_ACCOUNT; failure += 1) {
      await limiter.recordFailure('10.0.0.1', 'Operator');
    }
    expect((await limiter.check('10.0.0.1', 'OPERATOR')).isAllowed).toBe(false);
  });

  it('sweeps expired windows when a new window starts', async () => {
    const [limiter] = replicas();
    await limiter.recordFailure('10.0.0.1', 'operator');
    advance(RATE_WINDOW_MS);
    await limiter.recordFailure('10.0.0.2', 'operator');
    const { rows } = await pool.query('SELECT 1 FROM login_rate_windows');
    expect(rows).toHaveLength(1);
  });
});
