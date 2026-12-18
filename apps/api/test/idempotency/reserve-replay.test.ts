import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ReserveResponseSchema } from 'contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { useReconciliation } from '../wallet/reconciliation-helper';
import { expectReconciled, ledgerKinds } from '../wallet/operations-helpers';
import { countRows, reserveRequest, walletState } from '../wallet/reserve-helpers';
import { postWallet, startApi, withoutReplayFlag, type HttpAnswer } from './http-app';

// spec 003 CA-3: the same reserveId sent 100 times at once produces exactly one hold and one
// decision; every other answer is the stored response with idempotentReplay: true. The unique
// (operation, reserveId) key in PostgreSQL is the arbiter, never application memory.
const db = useTestDatabase();
// spec 003 CA-11: the whole database reconciles after every test of this file.
useReconciliation(db);
const STORM = 100;
let app: NestFastifyApplication;

beforeAll(async () => {
  await createPlayer(db.pool, 'storm-accept', 10_000n);
  await createPlayer(db.pool, 'storm-reject', 500n);
  await createPlayer(db.pool, 'replay-later', 10_000n);
  app = await startApi(db.url);
}, 60_000);

afterAll(async () => {
  await app.close();
});

async function operationRows(reserveId: string): Promise<number> {
  const { rows } = await db.pool.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM operations WHERE reserve_id = $1',
    [reserveId],
  );
  return rows[0]?.n ?? 0;
}

function storm(body: unknown): Promise<HttpAnswer[]> {
  return Promise.all(Array.from({ length: STORM }, () => postWallet(app, 'reserve', body)));
}

/** All answers are 200 contract responses of one decision, exactly one of them fresh. */
function expectOneDecision(answers: readonly HttpAnswer[]): Record<string, unknown> {
  for (const answer of answers) {
    expect(answer.status).toBe(200);
    expect(ReserveResponseSchema.safeParse(answer.body).success).toBe(true);
  }
  const fresh = answers.filter((answer) => answer.body.idempotentReplay === false);
  expect(fresh).toHaveLength(1);
  const original = fresh[0]?.body ?? {};
  for (const answer of answers) {
    expect(withoutReplayFlag(answer.body)).toEqual(withoutReplayFlag(original));
  }
  expect(answers.filter((answer) => answer.body.idempotentReplay === true)).toHaveLength(STORM - 1);
  return original;
}

describe('CA-3: 100 concurrent identical reserves', () => {
  it('accepted: one hold, one decision, one bet; 99 replays of the stored response', async () => {
    const request = reserveRequest({ playerId: 'storm-accept', stake: '7.00' });

    const answers = await storm(request);

    const original = expectOneDecision(answers);
    expect(original.decision).toBe('ACCEPTED');
    expect(await walletState(db.pool, 'storm-accept')).toMatchObject({
      balance: 10_000n,
      held: 700n,
    });
    expect(await ledgerKinds(db.pool, request.reserveId)).toEqual(['HOLD']);
    expect(await countRows(db.pool, 'decisions', 'storm-accept')).toBe(1);
    expect(await countRows(db.pool, 'bets', 'storm-accept')).toBe(1);
    expect(await operationRows(request.reserveId)).toBe(1);
    await expectReconciled(db.pool, 'storm-accept');
  });

  it('rejected: one decision, no ledger row, 99 replays of the same rejection', async () => {
    const request = reserveRequest({ playerId: 'storm-reject', stake: '10.00' });

    const answers = await storm(request);

    const original = expectOneDecision(answers);
    expect(original).toMatchObject({ decision: 'REJECTED', reasonCodes: ['INSUFFICIENT_FUNDS'] });
    expect(await walletState(db.pool, 'storm-reject')).toMatchObject({ balance: 500n, held: 0n });
    expect(await countRows(db.pool, 'ledger', 'storm-reject')).toBe(0);
    expect(await countRows(db.pool, 'decisions', 'storm-reject')).toBe(1);
    expect(await countRows(db.pool, 'bets', 'storm-reject')).toBe(0);
    await expectReconciled(db.pool, 'storm-reject');
  });
});

describe('CA-3: replays after the response and after a restart', () => {
  it('returns the stored response, not a new decision on the current state', async () => {
    const request = reserveRequest({ playerId: 'replay-later', stake: '10.00' });
    const first = await postWallet(app, 'reserve', request);
    expect(first.body).toMatchObject({ decision: 'ACCEPTED', idempotentReplay: false });
    // The wallet changes after the decision: a replay must still show the stored balance.
    await postWallet(app, 'reserve', reserveRequest({ playerId: 'replay-later', stake: '20.00' }));

    const later = await postWallet(app, 'reserve', request);
    await app.close();
    app = await startApi(db.url);
    const afterRestart = await postWallet(app, 'reserve', request);

    for (const replay of [later, afterRestart]) {
      expect(replay.status).toBe(200);
      expect(replay.body.idempotentReplay).toBe(true);
      expect(withoutReplayFlag(replay.body)).toEqual(withoutReplayFlag(first.body));
    }
    expect(await walletState(db.pool, 'replay-later')).toMatchObject({ held: 3_000n });
    expect(await ledgerKinds(db.pool, request.reserveId)).toEqual(['HOLD']);
    expect(await countRows(db.pool, 'decisions', 'replay-later')).toBe(2);
    await expectReconciled(db.pool, 'replay-later');
  });
});
