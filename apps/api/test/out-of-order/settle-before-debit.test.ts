import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OperationsService } from '../../src/wallet/operations.service';
import type { ReserveService } from '../../src/wallet/reserve.service';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { useReconciliation } from '../wallet/reconciliation-helper';
import {
  acceptedBet,
  answered,
  betRow,
  debitRequest,
  expectReconciled,
  ledgerKinds,
  operationsServiceFor,
  settleRequest,
  type BetKey,
} from '../wallet/operations-helpers';
import { reserveServiceFor, walletState } from '../wallet/reserve-helpers';

// spec 003 CA-6 (D008): a settle that arrives before the debit charges and settles the bet in one
// transaction; the late debit is a no-op answered 200 ALREADY_APPLIED. Money moves exactly once.
const db = useTestDatabase();
// spec 003 CA-11: the whole database reconciles after every test of this file.
useReconciliation(db);
const RACES = 15;
let pool: Pool;
let reserves: ReserveService;
let operations: OperationsService;
let playerSequence = 0;

beforeAll(() => {
  pool = new Pool({ connectionString: db.url, max: RACES * 2 });
  reserves = reserveServiceFor(pool);
  operations = operationsServiceFor(pool);
});

afterAll(async () => {
  await pool.end();
});

/** A new player with 100.00 and one accepted bet of 10.00 at 2.00 (potential payout 20.00). */
async function newBet(): Promise<BetKey> {
  playerSequence += 1;
  const playerId = `sbd-${String(playerSequence)}`;
  await createPlayer(db.pool, playerId, 10_000n);
  return acceptedBet(reserves, { playerId });
}

describe('spec 003 CA-6: settle before debit', () => {
  it('WON on a reserved bet charges the stake and pays the payout in one step', async () => {
    const bet = await newBet();
    const response = answered(await operations.settle(settleRequest(bet, 'WON', '20.00')));
    expect(response).toMatchObject({
      operation: 'SETTLE',
      outcome: 'APPLIED',
      betState: 'SETTLED',
      balance: { total: '110.00', held: '0.00', available: '110.00' },
    });
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'DEBIT', 'PAYOUT']);
    expect(await betRow(db.pool, bet.reserveId)).toMatchObject({
      state: 'SETTLED',
      settleResult: 'WON',
      isDebited: true,
    });
    await expectReconciled(db.pool, bet.playerId);
  });

  it('the late debit is 200 ALREADY_APPLIED and moves no money', async () => {
    const bet = await newBet();
    answered(await operations.settle(settleRequest(bet, 'WON', '20.00')));
    const late = await operations.debit(debitRequest(bet));
    expect(late.kind).toBe('APPLIED');
    expect(answered(late)).toMatchObject({
      operation: 'DEBIT',
      outcome: 'ALREADY_APPLIED',
      betState: 'SETTLED',
      idempotentReplay: false,
      balance: { total: '110.00', held: '0.00' },
    });
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'DEBIT', 'PAYOUT']);
    const replay = answered(await operations.debit(debitRequest(bet)));
    expect(replay).toMatchObject({ outcome: 'ALREADY_APPLIED', idempotentReplay: true });
    expect((await walletState(db.pool, bet.playerId)).balance).toBe(11_000n);
    await expectReconciled(db.pool, bet.playerId);
  });

  it('LOST on a reserved bet charges the stake once; the late debit is a no-op', async () => {
    const bet = await newBet();
    answered(await operations.settle(settleRequest(bet, 'LOST')));
    expect(answered(await operations.debit(debitRequest(bet))).outcome).toBe('ALREADY_APPLIED');
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'DEBIT']);
    expect(await walletState(db.pool, bet.playerId)).toEqual({
      balance: 9_000n,
      held: 0n,
      exposure: 0n,
    });
    await expectReconciled(db.pool, bet.playerId);
  });
});

describe('spec 003 CA-6: debit and settle racing on one bet', () => {
  it(`${String(RACES)} races: the stake is charged exactly once whichever wins`, async () => {
    const bets: BetKey[] = [];
    for (let index = 0; index < RACES; index += 1) bets.push(await newBet());
    const results = await Promise.allSettled(
      bets.flatMap((bet) => [
        operations.debit(debitRequest(bet)),
        operations.settle(settleRequest(bet, 'WON', '20.00')),
      ]),
    );
    expect(results.filter((result) => result.status === 'rejected')).toEqual([]);
    for (const bet of bets) {
      expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'DEBIT', 'PAYOUT']);
      expect((await walletState(db.pool, bet.playerId)).balance).toBe(11_000n);
      await expectReconciled(db.pool, bet.playerId);
    }
  });
});
