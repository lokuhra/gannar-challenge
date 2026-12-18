import { beforeAll, describe, expect, it } from 'vitest';
import type { ReserveService } from '../../src/wallet/reserve.service';
import type { OperationsService } from '../../src/wallet/operations.service';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { useReconciliation } from './reconciliation-helper';
import {
  acceptedBet,
  answered,
  betRow,
  cancelRequest,
  debitRequest,
  expectReconciled,
  expectRejected,
  ledgerKinds,
  operationsServiceFor,
  settleRequest,
  snapshot,
  type BetKey,
} from './operations-helpers';
import { eventLiabilityUsed, reserveServiceFor, selection, walletState } from './reserve-helpers';

// spec 003 money model: debit, settle and cancel move exactly the amounts of the table, once, and
// the reconciliation invariants hold after every scenario (conventions/03, CA-11 helper).
const db = useTestDatabase();
// spec 003 CA-11: the whole database reconciles after every test of this file.
useReconciliation(db);
let reserves: ReserveService;
let operations: OperationsService;
let playerSequence = 0;

beforeAll(() => {
  reserves = reserveServiceFor(db.pool);
  operations = operationsServiceFor(db.pool);
});

/** A new player with 100.00 and one accepted bet of 10.00 at 2.00 (payout 20.00) on `eventId`. */
async function playerWithBet(eventId: string): Promise<BetKey> {
  playerSequence += 1;
  const playerId = `op-${String(playerSequence)}`;
  await createPlayer(db.pool, playerId, 10_000n);
  return acceptedBet(reserves, { playerId, selections: [selection(eventId)] });
}

describe('spec 003 debit', () => {
  it('turns the hold into a charge: balance and held drop by the stake, bet DEBITED', async () => {
    const bet = await playerWithBet('OP-D1');
    const response = answered(await operations.debit(debitRequest(bet)));
    expect(response).toMatchObject({
      reserveId: bet.reserveId,
      operation: 'DEBIT',
      outcome: 'APPLIED',
      betState: 'DEBITED',
      idempotentReplay: false,
      balance: { total: '90.00', held: '0.00', available: '90.00' },
    });
    expect(await walletState(db.pool, bet.playerId)).toEqual({
      balance: 9_000n,
      held: 0n,
      exposure: 1_000n,
    });
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'DEBIT']);
    expect(await betRow(db.pool, bet.reserveId)).toMatchObject({ state: 'DEBITED' });
    await expectReconciled(db.pool, bet.playerId);
  });

  it('a replay returns the stored response and moves no money', async () => {
    const bet = await playerWithBet('OP-D2');
    const first = answered(await operations.debit(debitRequest(bet)));
    const replay = await operations.debit(debitRequest(bet));
    expect(replay.kind).toBe('REPLAY');
    expect(answered(replay)).toEqual({ ...first, idempotentReplay: true });
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'DEBIT']);
    await expectReconciled(db.pool, bet.playerId);
  });

  it('rejects an amount different from the stake with 409 and changes nothing', async () => {
    const bet = await playerWithBet('OP-D3');
    const before = await snapshot(db.pool, bet);
    expectRejected(await operations.debit(debitRequest(bet, '9.99')), 409, 'INVALID_STATE');
    expect(await snapshot(db.pool, bet)).toEqual(before);
    answered(await operations.debit(debitRequest(bet)));
  });

  it('rejects a playerId that does not own the bet with 409 and changes nothing', async () => {
    const bet = await playerWithBet('OP-D4');
    const intruder = await playerWithBet('OP-D4B');
    const before = await snapshot(db.pool, bet);
    const result = await operations.debit({ ...debitRequest(bet), playerId: intruder.playerId });
    expectRejected(result, 409, 'INVALID_STATE');
    expect(await snapshot(db.pool, bet)).toEqual(before);
  });
});

describe('spec 003 settle after debit', () => {
  it('WON pays the payout once and closes the liability', async () => {
    const bet = await playerWithBet('OP-S1');
    answered(await operations.debit(debitRequest(bet)));
    const response = answered(await operations.settle(settleRequest(bet, 'WON', '20.00')));
    expect(response).toMatchObject({
      operation: 'SETTLE',
      outcome: 'APPLIED',
      betState: 'SETTLED',
      balance: { total: '110.00', held: '0.00' },
    });
    expect(await walletState(db.pool, bet.playerId)).toEqual({
      balance: 11_000n,
      held: 0n,
      exposure: 0n,
    });
    expect(await eventLiabilityUsed(db.pool, 'OP-S1')).toBe(0n);
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'DEBIT', 'PAYOUT']);
    expect(await betRow(db.pool, bet.reserveId)).toMatchObject({
      state: 'SETTLED',
      settleResult: 'WON',
      payout: '2000',
    });
    await expectReconciled(db.pool, bet.playerId);
  });

  it('WON may pay less than the potential payout', async () => {
    const bet = await playerWithBet('OP-S2');
    answered(await operations.debit(debitRequest(bet)));
    answered(await operations.settle(settleRequest(bet, 'WON', '15.00')));
    expect((await walletState(db.pool, bet.playerId)).balance).toBe(10_500n);
    await expectReconciled(db.pool, bet.playerId);
  });

  it('LOST moves no money (the stake was charged) and closes the liability', async () => {
    const bet = await playerWithBet('OP-S3');
    answered(await operations.debit(debitRequest(bet)));
    answered(await operations.settle(settleRequest(bet, 'LOST')));
    expect(await walletState(db.pool, bet.playerId)).toEqual({
      balance: 9_000n,
      held: 0n,
      exposure: 0n,
    });
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'DEBIT']);
    expect(await eventLiabilityUsed(db.pool, 'OP-S3')).toBe(0n);
    await expectReconciled(db.pool, bet.playerId);
  });

  it('VOID refunds the stake', async () => {
    const bet = await playerWithBet('OP-S4');
    answered(await operations.debit(debitRequest(bet)));
    answered(await operations.settle(settleRequest(bet, 'VOID')));
    expect((await walletState(db.pool, bet.playerId)).balance).toBe(10_000n);
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'DEBIT', 'REFUND']);
    await expectReconciled(db.pool, bet.playerId);
  });
});

describe('spec 003 settle validation', () => {
  it('PAYOUT_EXCEEDS_POTENTIAL is 422, changes nothing, and the corrected settle still applies', async () => {
    const bet = await playerWithBet('OP-S5');
    answered(await operations.debit(debitRequest(bet)));
    const before = await snapshot(db.pool, bet);
    const result = await operations.settle(settleRequest(bet, 'WON', '20.01'));
    expectRejected(result, 422, 'PAYOUT_EXCEEDS_POTENTIAL');
    expect(await snapshot(db.pool, bet)).toEqual(before);
    answered(await operations.settle(settleRequest(bet, 'WON', '20.00')));
    expect((await walletState(db.pool, bet.playerId)).balance).toBe(11_000n);
    await expectReconciled(db.pool, bet.playerId);
  });
});

describe('spec 003 VOID and cancel', () => {
  it('VOID before debit releases the hold without charging', async () => {
    const bet = await playerWithBet('OP-V1');
    const response = answered(await operations.settle(settleRequest(bet, 'VOID')));
    expect(response.balance).toMatchObject({ total: '100.00', held: '0.00' });
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'RELEASE']);
    expect(await betRow(db.pool, bet.reserveId)).toMatchObject({
      state: 'SETTLED',
      settleResult: 'VOID',
      isDebited: false,
    });
    await expectReconciled(db.pool, bet.playerId);
  });

  it('cancel before debit releases the hold, exposure and event liability', async () => {
    const bet = await playerWithBet('OP-C1');
    const response = answered(await operations.cancel(cancelRequest(bet, 'match abandoned')));
    expect(response).toMatchObject({ operation: 'CANCEL', betState: 'CANCELLED' });
    expect(await walletState(db.pool, bet.playerId)).toEqual({
      balance: 10_000n,
      held: 0n,
      exposure: 0n,
    });
    expect(await eventLiabilityUsed(db.pool, 'OP-C1')).toBe(0n);
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'RELEASE']);
    await expectReconciled(db.pool, bet.playerId);
  });

  it('cancel after debit refunds the stake', async () => {
    const bet = await playerWithBet('OP-C2');
    answered(await operations.debit(debitRequest(bet)));
    answered(await operations.cancel(cancelRequest(bet)));
    expect(await walletState(db.pool, bet.playerId)).toEqual({
      balance: 10_000n,
      held: 0n,
      exposure: 0n,
    });
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'DEBIT', 'REFUND']);
    await expectReconciled(db.pool, bet.playerId);
  });
});
