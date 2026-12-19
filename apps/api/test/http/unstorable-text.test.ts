import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, expectError, type Answer } from '../backoffice/backoffice-helpers';
import { useTestDatabase } from '../db/test-database';
import { PROVIDER_KEY, startApi } from '../idempotency/http-app';

// T116 security review: text PostgreSQL cannot store (a NUL character, a lone UTF-16 surrogate) must be
// refused at the edge as a validation error, not reach the database and come back as 500 INTERNAL.
const NUL = String.fromCharCode(0);
const LONE_SURROGATE = String.fromCharCode(0xd800);
const db = useTestDatabase();
let app: NestFastifyApplication;

beforeAll(async () => {
  app = await startApi(db.url);
}, 60_000);

afterAll(async () => {
  await app.close();
});

const reserve = (market: string): Promise<Answer> =>
  call(app, 'POST', '/v1/wallet/reserve', {
    headers: { 'x-provider-key': PROVIDER_KEY },
    body: {
      reserveId: 'T116-1',
      playerId: 'player1',
      currency: 'USD',
      stake: '1.00',
      potentialPayout: '2.00',
      selections: [{ eventId: 'E-1', market, odds: '2.00', isLive: false }],
    },
  });

describe.each([
  ['a NUL character', NUL],
  ['a lone surrogate', LONE_SURROGATE],
])('a body string with %s', (_name, bad) => {
  it('operator login, without a session: 400', async () => {
    const answer = await call(app, 'POST', '/v1/backoffice/auth/login', {
      body: { username: `operator${bad}`, password: 'x' },
    });
    expectError(answer, 400, 'VALIDATION_FAILED');
  });

  it('player login: 400', async () => {
    const answer = await call(app, 'POST', '/v1/demo/players/login', {
      headers: { 'x-provider-key': PROVIDER_KEY },
      body: { username: `player1${bad}`, password: 'x', client: '203.0.113.9' },
    });
    expectError(answer, 400, 'VALIDATION_FAILED');
  });

  it('a nested field of a reserve: 400 naming the field', async () => {
    const error = expectError(await reserve(`MATCH_WINNER${bad}`), 400, 'VALIDATION_FAILED');
    expect(error.details).toEqual([{ path: 'selections.0.market', issue: 'Invalid characters' }]);
  });
});
