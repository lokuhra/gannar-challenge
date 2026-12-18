import { beforeAll, describe, expect, it } from 'vitest';
import { createBet, createPlayer, enumValues, PG } from './fixtures';
import { useTestDatabase } from './test-database';

const db = useTestDatabase();

const INSERT_ENTRY = `INSERT INTO ledger (player_id, reserve_id, kind, balance_delta, held_delta)
                      VALUES ('led-1', 'bet-1', $1, $2, $3)`;

beforeAll(async () => {
  await createPlayer(db.pool, 'led-1', 10_000n);
  await createBet(db.pool, {
    reserveId: 'bet-1',
    playerId: 'led-1',
    stake: 1_000n,
    potentialPayout: 2_000n,
  });
  await db.pool.query(INSERT_ENTRY, ['HOLD', 0, 1_000]);
});

describe('ledger: append-only', () => {
  it('rejects UPDATE of a ledger row', async () => {
    await expect(db.pool.query('UPDATE ledger SET held_delta = 1')).rejects.toMatchObject({
      code: PG.raiseException,
      message: expect.stringMatching(/append-only/) as unknown,
    });
  });

  it('rejects DELETE of a ledger row', async () => {
    await expect(db.pool.query('DELETE FROM ledger')).rejects.toMatchObject({
      code: PG.raiseException,
      message: expect.stringMatching(/append-only/) as unknown,
    });
  });

  it('rejects TRUNCATE of the ledger', async () => {
    await expect(db.pool.query('TRUNCATE ledger')).rejects.toMatchObject({
      code: PG.raiseException,
    });
    const { rows } = await db.pool.query<{ count: string }>('SELECT count(*) AS count FROM ledger');
    expect(rows[0]?.count).toBe('1');
  });
});

describe('ledger: entry kinds and deltas', () => {
  it('has exactly the kinds of spec 003', async () => {
    expect(await enumValues(db.pool, 'ledger_kind')).toEqual([
      'HOLD',
      'RELEASE',
      'DEBIT',
      'PAYOUT',
      'REFUND',
      'DEMO_TOPUP',
    ]);
  });

  it.each([
    ['HOLD', 0, -1],
    ['HOLD', 5, 5],
    ['RELEASE', 0, 1],
    ['DEBIT', -1_000, 0],
    ['DEBIT', 1_000, 1_000],
    ['PAYOUT', -1, 0],
    ['PAYOUT', 1, 1],
    ['REFUND', 0, 0],
  ])('rejects %s with balance_delta %d and held_delta %d', async (kind, balance, held) => {
    await expect(db.pool.query(INSERT_ENTRY, [kind, balance, held])).rejects.toMatchObject({
      code: PG.checkViolation,
    });
  });

  it.each([
    ['RELEASE', 0, -1_000],
    ['DEBIT', -1_000, -1_000],
    ['PAYOUT', 2_000, 0],
    ['REFUND', 1_000, 0],
  ])('accepts %s with balance_delta %d and held_delta %d', async (kind, balance, held) => {
    await db.pool.query(INSERT_ENTRY, [kind, balance, held]);
  });

  it('rejects an entry for an unknown bet', async () => {
    await expect(
      db.pool.query(
        "INSERT INTO ledger (player_id, reserve_id, kind, balance_delta, held_delta) VALUES ('led-1', 'nope', 'HOLD', 0, 1)",
      ),
    ).rejects.toMatchObject({ code: PG.foreignKeyViolation });
  });
});
