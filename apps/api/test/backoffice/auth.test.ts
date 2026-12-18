import { createHash } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { OperatorSchema } from 'contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { useTestDatabase } from '../db/test-database';
import { startApi } from '../idempotency/http-app';
import {
  call,
  DEMO_OPERATOR,
  DEMO_VIEWER,
  expectError,
  login,
  SESSION_COOKIE,
  sessionPairOf,
  setCookieOf,
} from './backoffice-helpers';

// T12: operator login (argon2id, uniform failures), the __Host-bo_session cookie, me, logout.
const db = useTestDatabase();
let app: NestFastifyApplication;

beforeAll(async () => {
  app = await startApi(db.url);
}, 60_000);

afterAll(async () => {
  await app.close();
});

const LOGIN = '/v1/backoffice/auth/login';
const ME = '/v1/backoffice/auth/me';
const LOGOUT = '/v1/backoffice/auth/logout';

function tokenOf(pair: string): string {
  return pair.slice(`${SESSION_COOKIE}=`.length);
}

describe('demo accounts (D903)', () => {
  it('are seeded by the migrations with argon2id hashes and their roles', async () => {
    const { rows } = await db.pool.query<{ username: string; role: string; password_hash: string }>(
      'SELECT username, role, password_hash FROM operators ORDER BY username',
    );
    expect(rows.map((row) => [row.username, row.role])).toEqual([
      ['operator', 'operator'],
      ['viewer', 'viewer'],
    ]);
    for (const row of rows) expect(row.password_hash).toMatch(/^\$argon2id\$v=19\$/);
  });

  it.each([
    [DEMO_OPERATOR, 'operator'],
    [DEMO_VIEWER, 'viewer'],
  ])('%o logs in with role %s', async (account, role) => {
    const answer = await call(app, 'POST', LOGIN, { body: account });
    expect(answer.status).toBe(200);
    expect(OperatorSchema.strict().parse(answer.body)).toEqual({
      username: account.username,
      role,
    });
  });
});

describe('session cookie', () => {
  it('is __Host- prefixed, HttpOnly, Secure, SameSite=Strict, Path=/ and has no Domain', async () => {
    const answer = await call(app, 'POST', LOGIN, { body: DEMO_OPERATOR });
    const cookie = setCookieOf(answer);
    const attributes = cookie
      .split(';')
      .slice(1)
      .map((part) => part.trim().toLowerCase());
    expect(cookie.startsWith(`${SESSION_COOKIE}=`)).toBe(true);
    expect(attributes).toEqual(
      expect.arrayContaining(['httponly', 'secure', 'samesite=strict', 'path=/']),
    );
    expect(attributes.some((attribute) => attribute.startsWith('domain'))).toBe(false);
    expect(attributes.some((attribute) => attribute.startsWith('max-age='))).toBe(true);
  });

  it('holds a random 256-bit token; the database stores only its SHA-256', async () => {
    const first = tokenOf(await login(app, DEMO_OPERATOR));
    const second = tokenOf(await login(app, DEMO_OPERATOR));
    expect(first).not.toBe(second);
    expect(Buffer.from(first, 'base64url')).toHaveLength(32);

    const digest = createHash('sha256').update(first, 'utf8').digest();
    const { rows } = await db.pool.query<{ count: string }>(
      'SELECT count(*) FROM sessions WHERE token_hash = $1',
      [digest],
    );
    expect(rows[0]?.count).toBe('1');
  });
});

describe('login failures', () => {
  it('a wrong password and an unknown user get the same 401 answer', async () => {
    const wrongPassword = await call(app, 'POST', LOGIN, {
      body: { username: 'operator', password: 'not-the-password' },
    });
    const unknownUser = await call(app, 'POST', LOGIN, {
      body: { username: 'nobody', password: 'operator-demo' },
    });
    const first = expectError(wrongPassword, 401, 'UNAUTHORIZED');
    const second = expectError(unknownUser, 401, 'UNAUTHORIZED');
    expect(first.message).toBe(second.message);
    expect(wrongPassword.headers['set-cookie']).toBeUndefined();
    expect(unknownUser.headers['set-cookie']).toBeUndefined();
  });

  it('rejects a malformed body with 400 and unknown fields', async () => {
    expectError(
      await call(app, 'POST', LOGIN, { body: { username: 'operator' } }),
      400,
      'VALIDATION_FAILED',
    );
    expectError(
      await call(app, 'POST', LOGIN, { body: { ...DEMO_OPERATOR, role: 'operator' } }),
      400,
      'VALIDATION_FAILED',
    );
  });
});

describe('me', () => {
  it('returns the operator of the session', async () => {
    const cookie = await login(app, DEMO_VIEWER);
    const answer = await call(app, 'GET', ME, { cookie });
    expect(answer.status).toBe(200);
    expect(OperatorSchema.strict().parse(answer.body)).toEqual({
      username: 'viewer',
      role: 'viewer',
    });
  });

  it('answers 401 without a cookie, with a forged token and with a malformed cookie', async () => {
    expectError(await call(app, 'GET', ME), 401, 'UNAUTHORIZED');
    const forged = `${SESSION_COOKIE}=${Buffer.alloc(32, 7).toString('base64url')}`;
    expectError(await call(app, 'GET', ME, { cookie: forged }), 401, 'UNAUTHORIZED');
    expectError(
      await call(app, 'GET', ME, { cookie: `${SESSION_COOKIE}=%%%` }),
      401,
      'UNAUTHORIZED',
    );
    expectError(await call(app, 'GET', ME, { cookie: 'other=1' }), 401, 'UNAUTHORIZED');
  });

  it('answers 401 once the session has expired', async () => {
    const cookie = await login(app, DEMO_OPERATOR);
    const digest = createHash('sha256').update(tokenOf(cookie), 'utf8').digest();
    await db.pool.query(
      `UPDATE sessions SET created_at = now() - interval '10 hours', expires_at = now() - interval '1 second'
       WHERE token_hash = $1`,
      [digest],
    );
    expectError(await call(app, 'GET', ME, { cookie }), 401, 'UNAUTHORIZED');
  });
});

describe('logout', () => {
  it('ends the session (204), clears the cookie, and the token no longer works', async () => {
    const cookie = await login(app, DEMO_OPERATOR);
    const answer = await call(app, 'POST', LOGOUT, { cookie });
    expect(answer.status).toBe(204);
    const cleared = setCookieOf(answer).toLowerCase();
    expect(cleared.startsWith(`${SESSION_COOKIE.toLowerCase()}=;`)).toBe(true);
    expect(cleared).toContain('max-age=0');
    expectError(await call(app, 'GET', ME, { cookie }), 401, 'UNAUTHORIZED');
  });

  it('answers 401 without a session', async () => {
    expectError(await call(app, 'POST', LOGOUT), 401, 'UNAUTHORIZED');
  });
});

describe('cross-site requests', () => {
  it('refuses a state-changing request a browser marks cross-site (CSRF, defence in depth)', async () => {
    const cookie = await login(app, DEMO_OPERATOR);
    expectError(
      await call(app, 'POST', LOGOUT, { cookie, headers: { 'sec-fetch-site': 'cross-site' } }),
      403,
      'FORBIDDEN',
    );
    // The session is still valid: the refused request had no effect.
    expect((await call(app, 'GET', ME, { cookie })).status).toBe(200);
    expect(
      (await call(app, 'POST', LOGOUT, { cookie, headers: { 'sec-fetch-site': 'same-origin' } }))
        .status,
    ).toBe(204);
  });

  it('a login answer never carries the token in the body', async () => {
    const answer = await call(app, 'POST', LOGIN, { body: DEMO_OPERATOR });
    const token = tokenOf(sessionPairOf(answer));
    expect(JSON.stringify(answer.body)).not.toContain(token);
  });
});
