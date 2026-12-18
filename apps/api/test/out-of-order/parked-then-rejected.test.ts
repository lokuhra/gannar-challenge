import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OperationsService } from '../../src/wallet/operations.service';
import type { ReserveService } from '../../src/wallet/reserve.service';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase, createTestPool } from '../db/test-database';
import { useReconciliation } from '../wallet/reconciliation-helper';
import {
  cancelRequest,
  debitRequest,
  expectRejected,
  ledgerKinds,
  operationsServiceFor,
  parked,
  settleRequest,
  type BetKey,
} from '../wallet/operations-helpers';
import {
  countRows,
  isLedgerConsistent,
  nextReserveId,
  reserve,
  reserveRequest,
  reserveServiceFor,
  setPlayerLevel,
  walletState,
} from '../wallet/reserve-helpers';

// spec 003 CA-7b (D016): a parked settle (WON) or debit followed by a REJECTED reserve is moved to
// dead_letters (RESERVE_REJECTED) in the same transaction as the rejection and never moves money:
// balance and ledger unchanged, payout never credited.
const db = useTestDatabase();
// spec 003 CA-11: the whole database reconciles after every test of this file.
useReconciliation(db);
const RACES = 15;
/** More than the 100.00 opening balance: rejected INSUFFICIENT_FUNDS. */
const UNAFFORDABLE_STAKE = '100.01';
let pool: Pool;
let reserves: ReserveService;
let operations: OperationsService;
let playerSequence = 0;

beforeAll(() => {
  pool = createTestPool(db.url, RACES * 2);
  reserves = reserveServiceFor(pool);
  operations = operationsServiceFor(pool);
});

afterAll(async () => {
  await pool.end();
});

async function unknownBet(): Promise<BetKey> {
  playerSequence += 1;
  const playerId = `pr-${String(playerSequence)}`;
  await createPlayer(db.pool, playerId, 10_000n);
  return { reserveId: nextReserveId('PR'), playerId };
}

async function rejectedReserve(bet: BetKey, stake = UNAFFORDABLE_STAKE): Promise<string[]> {
  const response = await reserve(reserves, reserveRequest({ ...bet, stake }));
  expect(response.decision).toBe('REJECTED');
  return response.reasonCodes;
}

async function deadLetters(reserveId: string): Promise<{ operation: string; reason: string }[]> {
  const { rows } = await db.pool.query<{ operation: string; reason: string }>(
    'SELECT operation, reason FROM dead_letters WHERE reserve_id = $1 ORDER BY operation',
    [reserveId],
  );
  return rows;
}

/** No money moved for the player and nothing is left pending for the bet. */
async function expectNoMoney(bet: BetKey): Promise<void> {
  expect(await walletState(db.pool, bet.playerId)).toEqual({
    balance: 10_000n,
    held: 0n,
    exposure: 0n,
  });
  expect(await countRows(db.pool, 'ledger', bet.playerId)).toBe(0);
  expect(await countRows(db.pool, 'bets', bet.playerId)).toBe(0);
  const { rows } = await db.pool.query(
    'SELECT 1 FROM inbox_events WHERE reserve_id = $1 AND applied_at IS NULL',
    [bet.reserveId],
  );
  expect(rows).toEqual([]);
  expect(await isLedgerConsistent(db.pool, bet.playerId)).toBe(true);
}

describe('spec 003 CA-7b: parked event, then the reserve is rejected', () => {
  it('a parked settle WON is dead-lettered and the payout is never credited', async () => {
    const bet = await unknownBet();
    const first = parked(await operations.settle(settleRequest(bet, 'WON', '200.00')));
    expect(await rejectedReserve(bet)).toEqual(['INSUFFICIENT_FUNDS']);
    expect(await deadLetters(bet.reserveId)).toEqual([
      { operation: 'SETTLE', reason: 'RESERVE_REJECTED' },
    ]);
    await expectNoMoney(bet);
    expect(first).toMatchObject({ operation: 'SETTLE', status: 'PARKED' });
    // T40a (D120): a dead-lettered key no longer replays its 202 PARKED; it is refused.
    expectRejected(
      await operations.settle(settleRequest(bet, 'WON', '200.00')),
      409,
      'INVALID_STATE',
    );
    await expectNoMoney(bet);
  });

  it('a parked debit is dead-lettered and nothing is charged (blocked player)', async () => {
    const bet = await unknownBet();
    await setPlayerLevel(db.pool, bet.playerId, 'BLOCKED', true);
    parked(await operations.debit(debitRequest(bet)));
    expect(await rejectedReserve(bet, '10.00')).toEqual(['PLAYER_BLOCKED']);
    expect(await deadLetters(bet.reserveId)).toEqual([
      { operation: 'DEBIT', reason: 'RESERVE_REJECTED' },
    ]);
    await expectNoMoney(bet);
  });

  it('parked debit and settle, then a cancel: the reserve is rejected and both are dead-lettered', async () => {
    const bet = await unknownBet();
    parked(await operations.debit(debitRequest(bet)));
    parked(await operations.settle(settleRequest(bet, 'WON', '20.00')));
    parked(await operations.cancel(cancelRequest(bet)));
    expect(await rejectedReserve(bet, '10.00')).toEqual(['ALREADY_CANCELLED']);
    expect(await deadLetters(bet.reserveId)).toEqual([
      { operation: 'DEBIT', reason: 'RESERVE_REJECTED' },
      { operation: 'SETTLE', reason: 'RESERVE_REJECTED' },
    ]);
    await expectNoMoney(bet);
  });

  it('after the rejection a new debit for the bet is 409 and moves no money', async () => {
    const bet = await unknownBet();
    parked(await operations.settle(settleRequest(bet, 'WON', '20.00')));
    await rejectedReserve(bet);
    expectRejected(await operations.debit(debitRequest(bet)), 409, 'INVALID_STATE');
    await expectNoMoney(bet);
  });

  it('a parked settle of an unknown player is dead-lettered when the reserve is rejected', async () => {
    const bet = { reserveId: nextReserveId('PR'), playerId: 'pr-nobody' };
    parked(await operations.settle(settleRequest(bet, 'WON', '20.00')));
    expect(await rejectedReserve(bet, '10.00')).toEqual(['UNKNOWN_PLAYER']);
    expect(await deadLetters(bet.reserveId)).toEqual([
      { operation: 'SETTLE', reason: 'RESERVE_REJECTED' },
    ]);
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual([]);
  });
});

describe('spec 003 CA-7b: settle racing with a reserve that is rejected', () => {
  it(`${String(RACES)} races: never a charge or a payout, nothing left pending`, async () => {
    const bets: BetKey[] = [];
    for (let index = 0; index < RACES; index += 1) bets.push(await unknownBet());
    const results = await Promise.allSettled(
      bets.flatMap((bet) => [
        operations.settle(settleRequest(bet, 'WON', '200.00')),
        reserves.reserve(reserveRequest({ ...bet, stake: UNAFFORDABLE_STAKE })),
      ]),
    );
    expect(results.filter((result) => result.status === 'rejected')).toEqual([]);
    for (const bet of bets) await expectNoMoney(bet);
  });
});
