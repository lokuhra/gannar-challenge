import { describe, expect, it } from 'vitest';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { useReconciliation } from '../wallet/reconciliation-helper';
import {
  answered,
  betRow,
  cancelRequest,
  debitRequest,
  expectReconciled,
  expectRejected,
  expiryFor,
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

// T40a item 2 (D105, D120): a parked event that was dead-lettered (RESERVE_REJECTED, INVALID_EVENT
// or INBOX_EXPIRED) will never be applied, so a retry of its key must not keep answering the
// stored 202 PARKED as if it were still pending. Same payload or a corrected one: 409
// INVALID_STATE, nothing stored, no money moved.
const db = useTestDatabase();
// spec 003 CA-11: the whole database reconciles after every test of this file.
useReconciliation(db);
const operations = (): ReturnType<typeof operationsServiceFor> => operationsServiceFor(db.pool);
let playerSequence = 0;

async function unknownBet(): Promise<BetKey> {
  playerSequence += 1;
  const playerId = `dl-${String(playerSequence)}`;
  await createPlayer(db.pool, playerId, 10_000n);
  return { reserveId: nextReserveId('DL'), playerId };
}

async function deadLetterReason(bet: BetKey, operation: string): Promise<string | undefined> {
  const { rows } = await db.pool.query<{ reason: string }>(
    'SELECT reason FROM dead_letters WHERE reserve_id = $1 AND operation = $2',
    [bet.reserveId, operation],
  );
  return rows[0]?.reason;
}

describe('T40a: retry of a key dead-lettered RESERVE_REJECTED', () => {
  it('the same settle is 409 INVALID_STATE, not the stored 202', async () => {
    const bet = await unknownBet();
    parked(await operations().settle(settleRequest(bet, 'WON', '200.00')));
    const rejected = await reserve(
      reserveServiceFor(db.pool),
      reserveRequest({ ...bet, stake: '100.01' }),
    );
    expect(rejected.decision).toBe('REJECTED');
    expect(await deadLetterReason(bet, 'SETTLE')).toBe('RESERVE_REJECTED');

    expectRejected(
      await operations().settle(settleRequest(bet, 'WON', '200.00')),
      409,
      'INVALID_STATE',
    );
    expectRejected(
      await operations().settle(settleRequest(bet, 'LOST', '0.00')),
      409,
      'INVALID_STATE',
    );
    expect(await walletState(db.pool, bet.playerId)).toEqual({
      balance: 10_000n,
      held: 0n,
      exposure: 0n,
    });
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual([]);
  });

  it('the same debit is 409 INVALID_STATE', async () => {
    const bet = await unknownBet();
    parked(await operations().debit(debitRequest(bet)));
    await reserve(reserveServiceFor(db.pool), reserveRequest({ ...bet, stake: '100.01' }));
    expect(await deadLetterReason(bet, 'DEBIT')).toBe('RESERVE_REJECTED');
    expectRejected(await operations().debit(debitRequest(bet)), 409, 'INVALID_STATE');
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual([]);
  });
});

describe('T40a: retry of a key dead-lettered INVALID_EVENT', () => {
  it('the same settle and a corrected one are 409 INVALID_STATE; the bet is never paid', async () => {
    const bet = await unknownBet();
    parked(await operations().settle(settleRequest(bet, 'WON', '20.01')));
    const accepted = await reserve(reserveServiceFor(db.pool), reserveRequest(bet));
    expect(accepted.decision).toBe('ACCEPTED');
    expect(await deadLetterReason(bet, 'SETTLE')).toBe('INVALID_EVENT');

    expectRejected(
      await operations().settle(settleRequest(bet, 'WON', '20.01')),
      409,
      'INVALID_STATE',
    );
    expectRejected(
      await operations().settle(settleRequest(bet, 'WON', '20.00')),
      409,
      'INVALID_STATE',
    );
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD']);
    expect(await betRow(db.pool, bet.reserveId)).toMatchObject({ state: 'RESERVED' });

    // The bet is not stranded: a cancel (its own key) still closes it.
    expect(answered(await operations().cancel(cancelRequest(bet)))).toMatchObject({
      outcome: 'APPLIED',
      betState: 'CANCELLED',
    });
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'RELEASE']);
    await expectReconciled(db.pool, bet.playerId);
  });

  it('a debit with the wrong amount, retried, is 409 INVALID_STATE and charges nothing', async () => {
    const bet = await unknownBet();
    parked(await operations().debit(debitRequest(bet, '9.99')));
    await reserve(reserveServiceFor(db.pool), reserveRequest(bet));
    expect(await deadLetterReason(bet, 'DEBIT')).toBe('INVALID_EVENT');
    expectRejected(await operations().debit(debitRequest(bet, '9.99')), 409, 'INVALID_STATE');
    expectRejected(await operations().debit(debitRequest(bet)), 409, 'INVALID_STATE');
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD']);
    await expectReconciled(db.pool, bet.playerId);
  });
});

describe('T40a: retry of a key dead-lettered INBOX_EXPIRED', () => {
  it('is 409 INVALID_STATE and is not parked again', async () => {
    const bet = await unknownBet();
    parked(await operations().settle(settleRequest(bet, 'WON', '20.00')));
    await db.pool.query(
      "UPDATE inbox_events SET received_at = now() - interval '2 days' WHERE reserve_id = $1",
      [bet.reserveId],
    );
    expect(await expiryFor(db.pool).expireInbox(86_400, 500)).toBe(1);
    expect(await deadLetterReason(bet, 'SETTLE')).toBe('INBOX_EXPIRED');
    expectRejected(
      await operations().settle(settleRequest(bet, 'WON', '20.00')),
      409,
      'INVALID_STATE',
    );
    const { rows } = await db.pool.query('SELECT 1 FROM inbox_events WHERE reserve_id = $1', [
      bet.reserveId,
    ]);
    expect(rows).toEqual([]);
  });
});

describe('T40a: a parked event that was applied keeps replaying its 202 (D106)', () => {
  it('the retry of an applied parked settle still answers the stored 202', async () => {
    const bet = await unknownBet();
    const first = parked(await operations().settle(settleRequest(bet, 'WON', '20.00')));
    await reserve(reserveServiceFor(db.pool), reserveRequest(bet));
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'DEBIT', 'PAYOUT']);
    expect(parked(await operations().settle(settleRequest(bet, 'WON', '20.00')))).toEqual(first);
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'DEBIT', 'PAYOUT']);
  });
});
