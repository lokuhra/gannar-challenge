import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OperationsService } from '../../src/wallet/operations.service';
import type { ReserveService } from '../../src/wallet/reserve.service';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase, createTestPool } from '../db/test-database';
import { useReconciliation } from '../wallet/reconciliation-helper';
import {
  answered,
  betRow,
  cancelRequest,
  debitRequest,
  expectReconciled,
  ledgerKinds,
  operationsServiceFor,
  parked,
  settleRequest,
  type BetKey,
} from '../wallet/operations-helpers';
import {
  nextReserveId,
  reserve,
  reserveRequest,
  reserveServiceFor,
  walletState,
} from '../wallet/reserve-helpers';

// spec 003 CA-7 (D008): a settle or debit for a bet not reserved yet is stored durably in
// inbox_events (202 PARKED) and applied exactly once when the reserve is accepted; a cancel before
// the reserve leaves a tombstone and the late reserve is rejected ALREADY_CANCELLED.
const db = useTestDatabase();
// spec 003 CA-11: the whole database reconciles after every test of this file.
useReconciliation(db);
const RACES = 15;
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

/** A new player with 100.00 and the key of a bet not reserved yet. */
async function unknownBet(): Promise<BetKey> {
  playerSequence += 1;
  const playerId = `pk-${String(playerSequence)}`;
  await createPlayer(db.pool, playerId, 10_000n);
  return { reserveId: nextReserveId('PK'), playerId };
}

/** Reserves the bet (10.00 at 2.00) and returns its decision. */
async function reserveBet(bet: BetKey): Promise<string> {
  return (await reserve(reserves, reserveRequest(bet))).decision;
}

async function pendingInbox(reserveId: string): Promise<string[]> {
  const { rows } = await db.pool.query<{ operation: string }>(
    `SELECT operation FROM inbox_events WHERE reserve_id = $1 AND applied_at IS NULL
     ORDER BY operation`,
    [reserveId],
  );
  return rows.map((row) => row.operation);
}

describe('spec 003 CA-7: settle before reserve', () => {
  it('is parked durably (202) and moves no money while the bet is unknown', async () => {
    const bet = await unknownBet();
    const response = parked(await operations.settle(settleRequest(bet, 'WON', '20.00')));
    expect(response).toMatchObject({ reserveId: bet.reserveId, operation: 'SETTLE' });
    expect(await pendingInbox(bet.reserveId)).toEqual(['SETTLE']);
    expect(await betRow(db.pool, bet.reserveId)).toBeUndefined();
    expect(await walletState(db.pool, bet.playerId)).toEqual({
      balance: 10_000n,
      held: 0n,
      exposure: 0n,
    });
    expect(parked(await operations.settle(settleRequest(bet, 'WON', '20.00')))).toEqual(response);
  });

  it('is applied exactly once when the reserve is accepted', async () => {
    const bet = await unknownBet();
    parked(await operations.settle(settleRequest(bet, 'WON', '20.00')));
    expect(await reserveBet(bet)).toBe('ACCEPTED');
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'DEBIT', 'PAYOUT']);
    expect(await betRow(db.pool, bet.reserveId)).toMatchObject({ state: 'SETTLED' });
    expect(await pendingInbox(bet.reserveId)).toEqual([]);
    expect(await reserveBet(bet)).toBe('ACCEPTED');
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'DEBIT', 'PAYOUT']);
    expect(await walletState(db.pool, bet.playerId)).toEqual({
      balance: 11_000n,
      held: 0n,
      exposure: 0n,
    });
    await expectReconciled(db.pool, bet.playerId);
  });
});

describe('spec 003 CA-7: debit before reserve', () => {
  it('is parked and charges once when the reserve is accepted', async () => {
    const bet = await unknownBet();
    parked(await operations.debit(debitRequest(bet)));
    expect(await reserveBet(bet)).toBe('ACCEPTED');
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'DEBIT']);
    expect(await betRow(db.pool, bet.reserveId)).toMatchObject({ state: 'DEBITED' });
    await expectReconciled(db.pool, bet.playerId);
  });

  it('debit and settle both parked: charged once, paid once', async () => {
    const bet = await unknownBet();
    parked(await operations.settle(settleRequest(bet, 'WON', '20.00')));
    parked(await operations.debit(debitRequest(bet)));
    expect(await reserveBet(bet)).toBe('ACCEPTED');
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'DEBIT', 'PAYOUT']);
    expect((await walletState(db.pool, bet.playerId)).balance).toBe(11_000n);
    await expectReconciled(db.pool, bet.playerId);
  });

  it('a parked event that is invalid for the bet is dead-lettered, never applied', async () => {
    const bet = await unknownBet();
    parked(await operations.settle(settleRequest(bet, 'WON', '20.01')));
    expect(await reserveBet(bet)).toBe('ACCEPTED');
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD']);
    expect(await betRow(db.pool, bet.reserveId)).toMatchObject({ state: 'RESERVED' });
    const { rows } = await db.pool.query<{ reason: string }>(
      'SELECT reason FROM dead_letters WHERE reserve_id = $1',
      [bet.reserveId],
    );
    expect(rows).toEqual([{ reason: 'INVALID_EVENT' }]);
    await expectReconciled(db.pool, bet.playerId);
  });
});

describe('spec 003 CA-7: cancel before reserve', () => {
  it('leaves a tombstone (202) and the late reserve is rejected ALREADY_CANCELLED', async () => {
    const bet = await unknownBet();
    const response = parked(await operations.cancel(cancelRequest(bet)));
    expect(response).toMatchObject({ operation: 'CANCEL' });
    const result = await reserves.reserve(reserveRequest(bet));
    expect(result).toMatchObject({
      kind: 'DECIDED',
      response: { decision: 'REJECTED', reasonCodes: ['ALREADY_CANCELLED'] },
    });
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual([]);
    expect(await betRow(db.pool, bet.reserveId)).toBeUndefined();
    expect(parked(await operations.cancel(cancelRequest(bet)))).toEqual(response);
    await expectReconciled(db.pool, bet.playerId);
  });
});

describe('spec 003 CA-7: reserve and settle racing', () => {
  it(`${String(RACES)} races: the settle is applied exactly once whichever arrives first`, async () => {
    const bets: BetKey[] = [];
    for (let index = 0; index < RACES; index += 1) bets.push(await unknownBet());
    const results = await Promise.allSettled(
      bets.flatMap((bet) => [
        operations.settle(settleRequest(bet, 'WON', '20.00')),
        reserves.reserve(reserveRequest(bet)),
      ]),
    );
    expect(results.filter((result) => result.status === 'rejected')).toEqual([]);
    for (const bet of bets) {
      expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'DEBIT', 'PAYOUT']);
      expect(await pendingInbox(bet.reserveId)).toEqual([]);
      await expectReconciled(db.pool, bet.playerId);
    }
  });
});

describe('spec 003 CA-7: answer of an operation applied directly', () => {
  it('a settle after the reserve is 200, not parked', async () => {
    const bet = await unknownBet();
    expect(await reserveBet(bet)).toBe('ACCEPTED');
    answered(await operations.settle(settleRequest(bet, 'LOST')));
    expect(await pendingInbox(bet.reserveId)).toEqual([]);
  });
});
