import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { useTestDatabase } from '../db/test-database';
import { PROVIDER_KEY, startApi } from '../idempotency/http-app';

// T55 (D924): the fixed demo accounts player1..player5, their login, the token version and the limiter.
const db = useTestDatabase({ keepDemoAccounts: true });
let app: NestFastifyApplication;

beforeAll(async () => {
  app = await startApi(db.url);
}, 60_000);

afterAll(async () => {
  await app.close();
});

const PASSWORD = 'player-demo';

async function request(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  body?: unknown,
  key: string | null = PROVIDER_KEY,
): Promise<{ status: number; body: Record<string, unknown>; headers: Record<string, unknown> }> {
  const response = await app.inject({
    method,
    url,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(key === null ? {} : { 'x-provider-key': key }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  const text = response.body;
  return {
    status: response.statusCode,
    body: text.length > 0 ? (JSON.parse(text) as Record<string, unknown>) : {},
    headers: response.headers,
  };
}

const login = (
  username: string,
  password: string,
  client = '10.0.0.1',
): ReturnType<typeof request> =>
  request('POST', '/v1/demo/players/login', { username, password, client });

describe('the seeded demo accounts', () => {
  it('are five players with argon2id hashes and their own USD wallet', async () => {
    const { rows } = await db.pool.query<{
      player_id: string;
      password_hash: string;
      currency: string;
      balance: string;
      token_version: number;
    }>(
      `SELECT p.player_id, p.password_hash, w.currency, w.balance::text, p.token_version
         FROM players p JOIN wallets w USING (player_id)
        WHERE p.password_hash IS NOT NULL ORDER BY p.player_id`,
    );
    expect(rows.map((row) => row.player_id)).toEqual([
      'player1',
      'player2',
      'player3',
      'player4',
      'player5',
    ]);
    for (const row of rows) {
      expect(row.password_hash).toMatch(/^\$argon2id\$v=19\$/);
      expect([row.currency, row.balance, row.token_version]).toEqual(['USD', '100000', 0]);
    }
    expect(new Set(rows.map((row) => row.password_hash)).size).toBe(5);
  });
});

describe('POST /v1/demo/players/login', () => {
  it('accepts the demo password and returns the account, its balance and the token version', async () => {
    const answer = await login('player3', PASSWORD, '10.0.0.3');
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({
      playerId: 'player3',
      displayName: 'Player 3',
      tokenVersion: 0,
      balance: { playerId: 'player3', currency: 'USD', total: '1000.00' },
    });
  });

  it('answers a wrong password and an unknown user with the same 401 and message', async () => {
    const wrong = await login('player1', 'not-the-password', '10.0.0.4');
    const unknown = await login('nobody', 'not-the-password', '10.0.0.5');
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual({ ...unknown.body, requestId: wrong.body['requestId'] });
  });

  it('does not let a player made by the simulator (no hash) log in', async () => {
    await request('POST', '/v1/demo/players', {
      players: [
        { playerId: 'sim-1', displayName: 'Sim', openingBalance: '10.00', currency: 'USD' },
      ],
    });
    expect((await login('sim-1', PASSWORD, '10.0.0.6')).status).toBe(401);
  });

  it('needs the provider key', async () => {
    const answer = await request(
      'POST',
      '/v1/demo/players/login',
      { username: 'player1', password: PASSWORD, client: 'x' },
      null,
    );
    expect(answer.status).toBe(401);
  });

  it('refuses a body with extra fields', async () => {
    const answer = await request('POST', '/v1/demo/players/login', {
      username: 'player1',
      password: PASSWORD,
      client: 'x',
      isAdmin: true,
    });
    expect(answer.status).toBe(400);
  });

  it('backs off one account from one client after repeated failures, with Retry-After, and not other clients', async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await login('player2', 'wrong', '10.9.9.9')).status).toBe(401);
    }
    const blocked = await login('player2', PASSWORD, '10.9.9.9');
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    // not a lockout of the account for everyone else
    expect((await login('player2', PASSWORD, '10.9.9.8')).status).toBe(200);
  });
});

describe('the limiter of the player login', () => {
  it('does not share its counters with the operator login of the same name and client', async () => {
    // app.inject calls come from 127.0.0.1: the same client the operator login is keyed on
    for (let attempt = 0; attempt < 5; attempt += 1) await login('operator', 'wrong', '127.0.0.1');
    const operator = await app.inject({
      method: 'POST',
      url: '/v1/backoffice/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ username: 'operator', password: 'operator-demo' }),
    });
    expect(operator.statusCode).not.toBe(429);
  });
});

describe('token version and logout', () => {
  it('starts at 0 and logout raises it, every time', async () => {
    const first = await request('GET', '/v1/demo/players/player4/auth');
    expect(first.body).toEqual({ tokenVersion: 0, isRevoked: false });
    expect((await request('DELETE', '/v1/demo/players/player4/auth')).status).toBe(204);
    expect((await request('GET', '/v1/demo/players/player4/auth')).body).toEqual({
      tokenVersion: 1,
      isRevoked: false,
    });
    expect((await login('player4', PASSWORD, '10.0.0.7')).body['tokenVersion']).toBe(1);
    await request('DELETE', '/v1/demo/players/player4/auth');
    expect((await request('GET', '/v1/demo/players/player4/auth')).body).toEqual({
      tokenVersion: 2,
      isRevoked: false,
    });
  });

  it('answers 404 for a player that does not exist and needs the provider key', async () => {
    expect((await request('GET', '/v1/demo/players/ghost/auth')).status).toBe(404);
    expect((await request('DELETE', '/v1/demo/players/ghost/auth')).status).toBe(404);
    expect((await request('GET', '/v1/demo/players/player1/auth', undefined, null)).status).toBe(
      401,
    );
    expect(
      (await request('DELETE', '/v1/demo/players/player1/auth', undefined, 'wrong-key-0123456789'))
        .status,
    ).toBe(401);
  });
});

describe('revoking one session token (T55a)', () => {
  const future = (): string => new Date(Date.now() + 3_600_000).toISOString();
  const revoke = (
    playerId: string,
    jti: string,
    expiresAt = future(),
  ): ReturnType<typeof request> =>
    request('PUT', `/v1/demo/players/${playerId}/revoked-tokens/${jti}`, { expiresAt });

  it('reports a token as revoked only after it was revoked, and leaves the other sessions and the version alone', async () => {
    const before = await request('GET', '/v1/demo/players/player1/auth?jti=session-a');
    expect(before.body).toEqual({ tokenVersion: 0, isRevoked: false });
    expect((await revoke('player1', 'session-a')).status).toBe(204);
    expect((await request('GET', '/v1/demo/players/player1/auth?jti=session-a')).body).toEqual({
      tokenVersion: 0,
      isRevoked: true,
    });
    // a second session of the same account keeps working
    expect((await request('GET', '/v1/demo/players/player1/auth?jti=session-b')).body).toEqual({
      tokenVersion: 0,
      isRevoked: false,
    });
    // the same jti of another account is not revoked
    expect(
      (await request('GET', '/v1/demo/players/player2/auth?jti=session-a')).body['isRevoked'],
    ).toBe(false);
  });

  it('is idempotent, validates its input, and answers 404 for an unknown player', async () => {
    expect((await revoke('player3', 'session-x')).status).toBe(204);
    expect((await revoke('player3', 'session-x')).status).toBe(204);
    expect((await revoke('player3', 'bad jti!')).status).toBe(400);
    expect(
      (await request('PUT', '/v1/demo/players/player3/revoked-tokens/s1', { nope: 1 })).status,
    ).toBe(400);
    expect((await revoke('ghost', 'session-x')).status).toBe(404);
    expect(
      (
        await request(
          'PUT',
          '/v1/demo/players/player3/revoked-tokens/s2',
          { expiresAt: future() },
          null,
        )
      ).status,
    ).toBe(401);
  });
});

describe('how long a revocation is kept (T55b)', () => {
  const revoke = (playerId: string, jti: string, expiresAt: string): ReturnType<typeof request> =>
    request('PUT', `/v1/demo/players/${playerId}/revoked-tokens/${jti}`, { expiresAt });

  it('keeps a revocation for at least the token lifetime plus skew, whatever the caller sent', async () => {
    await revoke('player4', 'short-lived', new Date(Date.now() + 1000).toISOString());
    const { rows } = await db.pool.query<{ seconds: number }>(
      "SELECT extract(epoch FROM expires_at - now())::int AS seconds FROM player_revoked_tokens WHERE jti = 'short-lived'",
    );
    // 8 h token lifetime + 5 min of clock skew between the BFF and the database, minus the test's own time
    expect(rows[0]?.seconds).toBeGreaterThanOrEqual(8 * 3600 + 290);
  });

  it('forgets a token once its (floored) expiry has passed, so the table does not grow for ever', async () => {
    await db.pool.query(
      "INSERT INTO player_revoked_tokens (player_id, jti, expires_at) VALUES ('player4', 'old-session', now() - interval '1 second')",
    );
    await revoke('player4', 'fresh-session', new Date().toISOString());
    const { rows } = await db.pool.query<{ jti: string }>(
      "SELECT jti FROM player_revoked_tokens WHERE player_id = 'player4' AND jti IN ('old-session', 'fresh-session')",
    );
    expect(rows.map((row) => row.jti)).toEqual(['fresh-session']);
  });

  it('cannot be rewritten by the app role (revocations are insert and delete only)', async () => {
    const { rows } = await db.pool.query<{ p: string }>(
      "SELECT privilege_type AS p FROM information_schema.role_table_grants WHERE grantee = 'gannar_app' AND table_name = 'player_revoked_tokens'",
    );
    expect(rows.map((row) => row.p)).not.toContain('UPDATE');
  });
});
