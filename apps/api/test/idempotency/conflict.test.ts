import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ErrorSchema } from 'contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { useReconciliation } from '../wallet/reconciliation-helper';
import {
  cancelRequest,
  debitRequest,
  expectReconciled,
  ledgerKinds,
  settleRequest,
  snapshot,
  type BetKey,
} from '../wallet/operations-helpers';
import { countRows, reserveRequest, selection, walletState } from '../wallet/reserve-helpers';
import { postWallet, startApi, type HttpAnswer } from './http-app';

// spec 003 CA-5: the same key with a different payload answers 409 IDEMPOTENCY_CONFLICT and changes
// nothing (wallet, ledger, bet, operations, inbox, liability). The fingerprint is the SHA-256 of
// the canonical payload (D106): key order, whitespace and equivalent odds spellings are not a
// different payload; any other field difference is.
const db = useTestDatabase();
// spec 003 CA-11: the whole database reconciles after every test of this file.
useReconciliation(db);
let app: NestFastifyApplication;
let playerSequence = 0;

beforeAll(async () => {
  app = await startApi(db.url);
}, 60_000);

afterAll(async () => {
  await app.close();
});

async function newPlayer(): Promise<string> {
  playerSequence += 1;
  const playerId = `conflict-${String(playerSequence)}`;
  await createPlayer(db.pool, playerId, 10_000n);
  return playerId;
}

/** A new player with 100.00 and one accepted bet of 10.00 at 2.00 (potential payout 20.00). */
async function newBet(): Promise<BetKey> {
  const request = reserveRequest({ playerId: await newPlayer() });
  expect((await postWallet(app, 'reserve', request)).body).toMatchObject({ decision: 'ACCEPTED' });
  return request;
}

function expectConflict(answer: HttpAnswer): void {
  expect(answer.status).toBe(409);
  expect(ErrorSchema.parse(answer.body).code).toBe('IDEMPOTENCY_CONFLICT');
}

function expectReplay(answer: HttpAnswer): void {
  expect(answer.status).toBe(200);
  expect(answer.body.idempotentReplay).toBe(true);
}

describe('CA-5: same key, different payload -> 409 and nothing changes', () => {
  it('reserve: other stake, other player or other selections', async () => {
    const bet = await newBet();
    const original = reserveRequest({ playerId: bet.playerId, reserveId: bet.reserveId });
    const before = await snapshot(db.pool, bet);
    const otherPlayer = await newPlayer();

    expectConflict(
      await postWallet(app, 'reserve', { ...original, stake: '11.00', potentialPayout: '22.00' }),
    );
    expectConflict(await postWallet(app, 'reserve', { ...original, playerId: otherPlayer }));
    expectConflict(
      await postWallet(app, 'reserve', { ...original, selections: [selection('E-2')] }),
    );

    expect(await snapshot(db.pool, bet)).toEqual(before);
    expect(await walletState(db.pool, otherPlayer)).toEqual({
      balance: 10_000n,
      held: 0n,
      exposure: 0n,
    });
    expect(await countRows(db.pool, 'decisions', otherPlayer)).toBe(0);
    expect(await countRows(db.pool, 'ledger', otherPlayer)).toBe(0);
    expect(await postWallet(app, 'reserve', original)).toMatchObject({
      status: 200,
      body: { decision: 'ACCEPTED', idempotentReplay: true },
    });
    await expectReconciled(db.pool, bet.playerId);
  });
});

describe('CA-5: debit, settle and cancel with a used key and a different payload', () => {
  it('debit: other amount', async () => {
    const bet = await newBet();
    expect((await postWallet(app, 'debit', debitRequest(bet))).status).toBe(200);
    const before = await snapshot(db.pool, bet);

    expectConflict(await postWallet(app, 'debit', debitRequest(bet, '9.00')));

    expect(await snapshot(db.pool, bet)).toEqual(before);
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'DEBIT']);
    await expectReconciled(db.pool, bet.playerId);
  });

  it('settle: other result or other payout', async () => {
    const bet = await newBet();
    expect((await postWallet(app, 'settle', settleRequest(bet, 'WON', '20.00'))).status).toBe(200);
    const before = await snapshot(db.pool, bet);

    expectConflict(await postWallet(app, 'settle', settleRequest(bet, 'WON', '19.00')));
    expectConflict(await postWallet(app, 'settle', settleRequest(bet, 'LOST')));
    expectConflict(await postWallet(app, 'settle', settleRequest(bet, 'VOID')));

    expect(await snapshot(db.pool, bet)).toEqual(before);
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'DEBIT', 'PAYOUT']);
    await expectReconciled(db.pool, bet.playerId);
  });

  it('cancel: a reason added, changed or dropped is a different payload', async () => {
    const bet = await newBet();
    expect((await postWallet(app, 'cancel', cancelRequest(bet, 'abandoned'))).status).toBe(200);
    const before = await snapshot(db.pool, bet);

    expectConflict(await postWallet(app, 'cancel', cancelRequest(bet, 'postponed')));
    expectConflict(await postWallet(app, 'cancel', cancelRequest(bet)));

    expect(await snapshot(db.pool, bet)).toEqual(before);
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'RELEASE']);
    await expectReconciled(db.pool, bet.playerId);
  });

  it('a parked settle: another payout is a conflict, nothing else is parked', async () => {
    const playerId = await newPlayer();
    const bet = { reserveId: reserveRequest({ playerId }).reserveId, playerId };
    expect((await postWallet(app, 'settle', settleRequest(bet, 'WON', '20.00'))).status).toBe(202);
    const before = await snapshot(db.pool, bet);

    expectConflict(await postWallet(app, 'settle', settleRequest(bet, 'WON', '15.00')));

    expect(await snapshot(db.pool, bet)).toEqual(before);
  });
});

describe('CA-5: concurrent duplicates with different payloads', () => {
  it('concurrent mixed payloads: one wins, its twins replay, the others get 409', async () => {
    const playerId = await newPlayer();
    const winner = reserveRequest({ playerId, stake: '10.00' });
    const loser = { ...winner, stake: '5.00', potentialPayout: '10.00' };

    const answers = await Promise.all(
      Array.from({ length: 40 }, (_, index) =>
        postWallet(app, 'reserve', index % 2 === 0 ? winner : loser),
      ),
    );

    const fresh = answers.filter((answer) => answer.body.idempotentReplay === false);
    expect(fresh).toHaveLength(1);
    expect(fresh[0]?.status).toBe(200);
    expect(answers.filter((answer) => answer.status === 409)).toHaveLength(20);
    expect(answers.filter((answer) => answer.body.idempotentReplay === true)).toHaveLength(19);
    const { held } = await walletState(db.pool, playerId);
    expect([1_000n, 500n]).toContain(held);
    expect(await ledgerKinds(db.pool, winner.reserveId)).toEqual(['HOLD']);
    await expectReconciled(db.pool, playerId);
  });
});

describe('CA-5: canonical payload, no false conflicts (D106)', () => {
  it('key order and whitespace of the JSON body do not change the fingerprint', async () => {
    const playerId = await newPlayer();
    const request = reserveRequest({ playerId });
    expect((await postWallet(app, 'reserve', request)).body).toMatchObject({
      decision: 'ACCEPTED',
    });
    const reordered = Object.fromEntries(Object.entries(request).reverse());
    const spaced = `{\n  ${Object.entries(request)
      .map(([key, value]) => `"${key}" :  ${JSON.stringify(value, null, 2)}`)
      .join(' ,\n  ')}\n}`;

    expectReplay(await postWallet(app, 'reserve', reordered));
    expectReplay(await postWallet(app, 'reserve', spaced));
    expect(await ledgerKinds(db.pool, request.reserveId)).toEqual(['HOLD']);
  });

  it('odds 2.5, 2.50 are the same odds: replay, not conflict', async () => {
    const playerId = await newPlayer();
    const selections = [selection('E-odds', '2.5')];
    const request = reserveRequest({ playerId, selections });
    expect((await postWallet(app, 'reserve', request)).body).toMatchObject({
      decision: 'ACCEPTED',
    });

    const sameOdds = { ...request, selections: [selection('E-odds', '2.50')] };
    expectReplay(await postWallet(app, 'reserve', sameOdds));
    const wholeOdds = reserveRequest({
      playerId,
      selections: [selection('E-whole', '3')],
    });
    expect((await postWallet(app, 'reserve', wholeOdds)).body).toMatchObject({
      decision: 'ACCEPTED',
    });
    expectReplay(
      await postWallet(app, 'reserve', {
        ...wholeOdds,
        selections: [selection('E-whole', '3.00')],
      }),
    );
    expect(await ledgerKinds(db.pool, request.reserveId)).toEqual(['HOLD']);
    expect(await ledgerKinds(db.pool, wholeOdds.reserveId)).toEqual(['HOLD']);
    await expectReconciled(db.pool, playerId);
  });

  it('money must be written with two decimals: 10 or 10.0 is a 400, not a replay', async () => {
    const bet = await newBet();
    const before = await snapshot(db.pool, bet);

    for (const amount of ['10', '10.0', '010.00']) {
      const answer = await postWallet(app, 'debit', { ...debitRequest(bet), amount });
      expect(answer.status).toBe(400);
      expect(ErrorSchema.parse(answer.body).code).toBe('VALIDATION_FAILED');
    }

    expect(await snapshot(db.pool, bet)).toEqual(before);
    expect((await postWallet(app, 'debit', debitRequest(bet))).body).toMatchObject({
      idempotentReplay: false,
    });
    await expectReconciled(db.pool, bet.playerId);
  });
});
