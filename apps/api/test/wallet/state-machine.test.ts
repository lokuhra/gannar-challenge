import type { ErrorCode } from 'contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import type { OperationResult } from '../../src/wallet/operations.repository';
import type { OperationsService } from '../../src/wallet/operations.service';
import type { ReserveService } from '../../src/wallet/reserve.service';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { useReconciliation } from './reconciliation-helper';
import {
  acceptedBet,
  answered,
  cancelRequest,
  debitRequest,
  elapseHold,
  expectReconciled,
  expectRejected,
  expiryFor,
  operationsServiceFor,
  settleRequest,
  snapshot,
  type BetKey,
} from './operations-helpers';
import { reserve, reserveRequest, reserveServiceFor } from './reserve-helpers';

// spec 003 CA-9: invalid transitions return 409 and change nothing (no money, no bet change, no
// stored operation, no parked event), so the state machine
// RESERVED -> DEBITED -> SETTLED | CANCELLED, RESERVED -> SETTLED | CANCELLED | EXPIRED holds.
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

async function newBet(): Promise<BetKey> {
  playerSequence += 1;
  const playerId = `sm-${String(playerSequence)}`;
  await createPlayer(db.pool, playerId, 10_000n);
  return acceptedBet(reserves, { playerId });
}

type Attempt = (bet: BetKey) => Promise<OperationResult>;

const debit: Attempt = (bet) => operations.debit(debitRequest(bet));
const settleWon: Attempt = (bet) => operations.settle(settleRequest(bet, 'WON', '20.00'));
const settleLost: Attempt = (bet) => operations.settle(settleRequest(bet, 'LOST'));
const cancel: Attempt = (bet) => operations.cancel(cancelRequest(bet));

/** Runs `attempt`, expects `status`/`code`, and that nothing observable changed. */
async function expectRefused(
  bet: BetKey,
  attempt: Attempt,
  status: number,
  code: ErrorCode,
): Promise<void> {
  const before = await snapshot(db.pool, bet);
  expectRejected(await attempt(bet), status, code);
  expect(await snapshot(db.pool, bet)).toEqual(before);
  await expectReconciled(db.pool, bet.playerId);
}

describe('spec 003 CA-9: terminal states reject new operations with 409', () => {
  it('CANCELLED rejects debit and settle', async () => {
    const bet = await newBet();
    answered(await cancel(bet));
    await expectRefused(bet, debit, 409, 'INVALID_STATE');
    await expectRefused(bet, settleWon, 409, 'INVALID_STATE');
  });

  it('CANCELLED after debit rejects settle (no payout on a refunded bet)', async () => {
    const bet = await newBet();
    answered(await debit(bet));
    answered(await cancel(bet));
    await expectRefused(bet, settleWon, 409, 'INVALID_STATE');
  });

  it('SETTLED rejects cancel (no refund after a payout)', async () => {
    const bet = await newBet();
    answered(await debit(bet));
    answered(await settleWon(bet));
    await expectRefused(bet, cancel, 409, 'INVALID_STATE');
  });

  it('SETTLED as VOID before any debit rejects a later debit (nothing left to charge)', async () => {
    const bet = await newBet();
    answered(await operations.settle(settleRequest(bet, 'VOID')));
    await expectRefused(bet, debit, 409, 'INVALID_STATE');
  });
});

describe('spec 003 CA-9: expired holds', () => {
  it('EXPIRED rejects debit, settle and cancel with RESERVE_EXPIRED', async () => {
    const bet = await newBet();
    await elapseHold(db.pool, bet.reserveId);
    expect(await expiryFor(db.pool).expireHolds(100)).toBeGreaterThanOrEqual(1);
    await expectRefused(bet, debit, 409, 'RESERVE_EXPIRED');
    await expectRefused(bet, settleLost, 409, 'RESERVE_EXPIRED');
    await expectRefused(bet, cancel, 409, 'RESERVE_EXPIRED');
  });

  it('a hold past its TTL is expired for operations even before the job runs', async () => {
    const bet = await newBet();
    await elapseHold(db.pool, bet.reserveId);
    await expectRefused(bet, debit, 409, 'RESERVE_EXPIRED');
    await expectRefused(bet, settleWon, 409, 'RESERVE_EXPIRED');
    await expectRefused(bet, cancel, 409, 'RESERVE_EXPIRED');
  });
});

describe('spec 003 CA-9: a rejected reserve has no bet to operate on', () => {
  it('debit, settle and cancel are 409 and park nothing', async () => {
    playerSequence += 1;
    const playerId = `sm-${String(playerSequence)}`;
    await createPlayer(db.pool, playerId, 10_000n);
    const request = reserveRequest({ playerId, stake: '100.01' });
    expect((await reserve(reserves, request)).decision).toBe('REJECTED');
    const bet = { reserveId: request.reserveId, playerId };
    await expectRefused(bet, debit, 409, 'INVALID_STATE');
    await expectRefused(bet, settleWon, 409, 'INVALID_STATE');
    await expectRefused(bet, cancel, 409, 'INVALID_STATE');
  });
});

describe('spec 003 CA-9: a refused operation does not consume its idempotency key', () => {
  it('after a 409 the same key can still apply once the state allows it', async () => {
    const bet = await newBet();
    expectRejected(await operations.debit(debitRequest(bet, '1.00')), 409, 'INVALID_STATE');
    const response = answered(await debit(bet));
    expect(response).toMatchObject({ outcome: 'APPLIED', idempotentReplay: false });
  });
});
