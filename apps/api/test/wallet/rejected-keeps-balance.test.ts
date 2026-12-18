import type { ReasonCode, ReserveRequest } from 'contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { createPlayer, HASH_A } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { useReconciliation } from './reconciliation-helper';
import {
  countRows,
  eventLiabilityUsed,
  reserve,
  reserveRequest,
  reserveServiceFor,
  selection,
  setPlayerLevel,
  walletState,
} from './reserve-helpers';

// spec 003 CA-1: a rejected reserve leaves wallet and ledger untouched (decision row only).
const db = useTestDatabase();
// spec 003 CA-11: the whole database reconciles after every test of this file.
useReconciliation(db);
const PLAYER = 'rej-1';

beforeAll(async () => {
  await createPlayer(db.pool, PLAYER, 10_000n);
  await createPlayer(db.pool, 'rej-blocked', 10_000n);
  await setPlayerLevel(db.pool, 'rej-blocked', 'BLOCKED', true);
});

async function expectRejectedWithoutMoney(
  request: ReserveRequest,
  expectedReason: ReasonCode,
): Promise<void> {
  const service = reserveServiceFor(db.pool);
  const before = await walletState(db.pool, request.playerId);
  const ledgerBefore = await countRows(db.pool, 'ledger', request.playerId);
  const eventBefore = await eventLiabilityUsed(db.pool, 'REJ-EV');

  const response = await reserve(service, request);

  expect(response.decision).toBe('REJECTED');
  expect(response.reasonCodes).toContain(expectedReason);
  expect(response.holdExpiresAt ?? null).toBeNull();
  expect(await walletState(db.pool, request.playerId)).toEqual(before);
  expect(await countRows(db.pool, 'ledger', request.playerId)).toBe(ledgerBefore);
  expect(await eventLiabilityUsed(db.pool, 'REJ-EV')).toBe(eventBefore);
  const { rows: bets } = await db.pool.query('SELECT 1 FROM bets WHERE reserve_id = $1', [
    request.reserveId,
  ]);
  expect(bets).toHaveLength(0);
  const { rows: decisions } = await db.pool.query<{ decision: string }>(
    'SELECT decision FROM decisions WHERE reserve_id = $1',
    [request.reserveId],
  );
  expect(decisions).toEqual([{ decision: 'REJECTED' }]);
}

describe('spec 003 CA-1: rejected reserve keeps balance and ledger', () => {
  it('insufficient funds', async () => {
    await expectRejectedWithoutMoney(
      reserveRequest({ playerId: PLAYER, stake: '100.01', selections: [selection('REJ-EV')] }),
      'INSUFFICIENT_FUNDS',
    );
  });

  it('payout mismatch (pure check)', async () => {
    await expectRejectedWithoutMoney(
      reserveRequest({
        playerId: PLAYER,
        selections: [selection('REJ-EV')],
        potentialPayout: '20.02',
      }),
      'PAYOUT_MISMATCH',
    );
  });

  it('blocked player', async () => {
    await expectRejectedWithoutMoney(
      reserveRequest({ playerId: 'rej-blocked', selections: [selection('REJ-EV')] }),
      'PLAYER_BLOCKED',
    );
  });

  it('cancel received before the reserve (tombstone)', async () => {
    const request = reserveRequest({ playerId: PLAYER, selections: [selection('REJ-EV')] });
    await db.pool.query(
      `INSERT INTO tombstones (reserve_id, payload, payload_hash) VALUES ($1, '{}', $2)`,
      [request.reserveId, HASH_A],
    );
    await expectRejectedWithoutMoney(request, 'ALREADY_CANCELLED');
  });

  it('unknown player gets a decision and no wallet is created', async () => {
    const service = reserveServiceFor(db.pool);
    const request = reserveRequest({ playerId: 'nobody', selections: [selection('REJ-EV')] });

    const response = await reserve(service, request);

    expect(response).toMatchObject({
      decision: 'REJECTED',
      reasonCodes: ['UNKNOWN_PLAYER'],
      balance: {
        playerId: 'nobody',
        currency: 'USD',
        total: '0.00',
        held: '0.00',
        available: '0.00',
      },
    });
    const { rows } = await db.pool.query("SELECT 1 FROM wallets WHERE player_id = 'nobody'");
    expect(rows).toHaveLength(0);
    expect(await countRows(db.pool, 'decisions', 'nobody')).toBe(1);
  });
});
