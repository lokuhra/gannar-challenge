import { beforeAll, describe, expect, it } from 'vitest';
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
  elapseHold,
  expectReconciled,
  expectRejected,
  operationsServiceFor,
  settleRequest,
  snapshot,
  type BetKey,
} from '../wallet/operations-helpers';
import { reserveServiceFor } from '../wallet/reserve-helpers';

// F3 of the self-check (docs/self-check.md, D150): a result the wallet refuses (expired hold,
// payout above the potential payout, ...) still changes nothing (CA-9), but it is kept in
// dead_letters with the reason, so "results are preserved" holds for a won bet whose debit never
// arrived. The record never blocks a corrected request.
const db = useTestDatabase();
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
  const playerId = `rr-${String(playerSequence)}`;
  await createPlayer(db.pool, playerId, 10_000n);
  return acceptedBet(reserves, { playerId });
}

interface RefusedRow {
  readonly operation: string;
  readonly reason: string;
  readonly payload: { readonly refusal?: { readonly code?: string; readonly status?: number } };
}

async function kept(bet: BetKey): Promise<RefusedRow[]> {
  const { rows } = await db.pool.query<RefusedRow>(
    'SELECT operation, reason, payload FROM dead_letters WHERE reserve_id = $1 ORDER BY dead_letter_id',
    [bet.reserveId],
  );
  return rows;
}

describe('F3: refused results are kept in dead_letters', () => {
  it('a won result for an expired hold is refused, changes nothing and is kept with its reason', async () => {
    const bet = await newBet();
    await elapseHold(db.pool, bet.reserveId);
    const before = await snapshot(db.pool, bet);
    expectRejected(
      await operations.settle(settleRequest(bet, 'WON', '20.00')),
      409,
      'RESERVE_EXPIRED',
    );
    expect(await snapshot(db.pool, bet)).toEqual(before);
    const rows = await kept(bet);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      operation: 'SETTLE',
      reason: 'REFUSED_RESULT',
      payload: { reserveId: bet.reserveId, result: 'WON', payout: '20.00' },
    });
    expect(rows[0]?.payload.refusal).toMatchObject({ status: 409, code: 'RESERVE_EXPIRED' });
    await expectReconciled(db.pool, bet.playerId);
  });

  it('a payout above the potential payout is refused and kept', async () => {
    const bet = await newBet();
    expectRejected(
      await operations.settle(settleRequest(bet, 'WON', '25.00')),
      422,
      'PAYOUT_EXCEEDS_POTENTIAL',
    );
    const rows = await kept(bet);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ operation: 'SETTLE', reason: 'REFUSED_RESULT' });
  });

  it('the same refusal repeated keeps one record and still answers 409', async () => {
    const bet = await newBet();
    await elapseHold(db.pool, bet.reserveId);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expectRejected(await operations.settle(settleRequest(bet, 'LOST')), 409, 'RESERVE_EXPIRED');
    }
    expect(await kept(bet)).toHaveLength(1);
  });

  it('a corrected result under the same key is still applied after a refusal', async () => {
    const bet = await newBet();
    answered(await operations.debit(debitRequest(bet)));
    expectRejected(
      await operations.settle(settleRequest(bet, 'WON', '25.00')),
      422,
      'PAYOUT_EXCEEDS_POTENTIAL',
    );
    answered(await operations.settle(settleRequest(bet, 'WON', '20.00')));
    expect((await betRow(db.pool, bet.reserveId))?.state).toBe('SETTLED');
    await expectReconciled(db.pool, bet.playerId);
  });

  it('a result for a bet that does not exist yet is parked, not kept as refused', async () => {
    const stranger = { reserveId: 'RR-UNKNOWN-1', playerId: 'rr-stranger' };
    await createPlayer(db.pool, stranger.playerId, 1_000n);
    // A bet that does not exist yet: parked (202), not refused, so nothing is kept.
    const result = await operations.settle(settleRequest(stranger, 'LOST'));
    expect(result).toMatchObject({ status: 202 });
    expect(await kept(stranger)).toHaveLength(0);
  });
});
