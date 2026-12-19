import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAX_FAILURES_PER_ACCOUNT } from '../../src/backoffice/auth/login-rate-limiter';
import { useTestDatabase } from '../db/test-database';
import { PROVIDER_KEY, startApi } from '../idempotency/http-app';
import { call, type Answer } from './backoffice-helpers';

// T40 security review: the login limit must hold against guesses sent in parallel, not only one by one.
const BURST = 20;
const db = useTestDatabase();
let app: NestFastifyApplication;

beforeAll(async () => {
  app = await startApi(db.url);
}, 60_000);

afterAll(async () => {
  await app.close();
});

/** How many of a burst of wrong passwords had their password actually checked (401), and were refused (429). */
function tally(answers: readonly Answer[]): { checked: number; refused: number } {
  return {
    checked: answers.filter((answer) => answer.status === 401).length,
    refused: answers.filter((answer) => answer.status === 429).length,
  };
}

const burst = (send: (index: number) => Promise<Answer>): Promise<Answer[]> =>
  Promise.all(Array.from({ length: BURST }, (_, index) => send(index)));

const bounded = { checked: MAX_FAILURES_PER_ACCOUNT, refused: BURST - MAX_FAILURES_PER_ACCOUNT };

describe('parallel password guesses', () => {
  it('back office: only the allowed number of guesses is checked', async () => {
    const answers = await burst((index) =>
      call(app, 'POST', '/v1/backoffice/auth/login', {
        body: { username: 'operator', password: `wrong-${String(index)}` },
      }),
    );
    expect(tally(answers)).toEqual(bounded);
  });

  it('player: only the allowed number of guesses is checked', async () => {
    const answers = await burst((index) =>
      call(app, 'POST', '/v1/demo/players/login', {
        headers: { 'x-provider-key': PROVIDER_KEY },
        body: { username: 'player1', password: `wrong-${String(index)}`, client: '203.0.113.7' },
      }),
    );
    expect(tally(answers)).toEqual(bounded);
  });
});
