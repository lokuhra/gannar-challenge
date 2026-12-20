import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPlayer } from '../db/fixtures';
import { createTestPool, useTestDatabase } from '../db/test-database';
import { operationsServiceFor, settleRequest } from '../wallet/operations-helpers';
import {
  nextReserveId,
  reserve,
  reserveRequest,
  reserveServiceFor,
  selection,
} from '../wallet/reserve-helpers';

// spec 003 CA-7c (D169), lock order: reserveId lock -> player closing lock. Reserve (demo event)
// and settle take both; the other order in one of them is a deadlock between the two. The proof is
// deterministic: while the reserveId lock is held elsewhere, the operation waiting for it must not
// already hold the closing lock of the player.
const db = useTestDatabase();
let pool: Pool;

beforeAll(() => {
  pool = createTestPool(db.url, 4);
});

afterAll(async () => {
  await pool.end();
});

async function isSomeoneWaiting(): Promise<boolean> {
  const { rows } = await db.pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM pg_stat_activity
     WHERE datname = current_database() AND wait_event_type = 'Lock'`,
  );
  return (rows[0]?.n ?? 0) > 0;
}

async function isClosingLockFree(playerId: string): Promise<boolean> {
  const { rows } = await db.pool.query<{ isFree: boolean }>(
    `SELECT pg_try_advisory_xact_lock(hashtextextended('closing:' || $1, 0)) AS "isFree"`,
    [playerId],
  );
  return rows[0]?.isFree ?? false;
}

/** Holds the reserveId lock, starts `operation`, and looks at the closing lock while it waits. */
async function closingLockWhileWaiting(
  bet: { reserveId: string; playerId: string },
  operation: () => Promise<unknown>,
): Promise<boolean> {
  const holder = await pool.connect();
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT lock_reserve_id($1)', [bet.reserveId]);
    const pending = operation();
    pending.catch(() => undefined);
    while (!(await isSomeoneWaiting())) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const isFree = await isClosingLockFree(bet.playerId);
    await holder.query('COMMIT');
    await pending;
    return isFree;
  } finally {
    holder.release();
  }
}

describe('CA-7c: the reserveId lock is taken before the player closing lock', () => {
  it('by a reserve on a demo event', async () => {
    const bet = { reserveId: nextReserveId(), playerId: 'p-order-reserve' };
    await createPlayer(db.pool, bet.playerId, 10_000n);

    const isFree = await closingLockWhileWaiting(bet, () =>
      reserve(
        reserveServiceFor(pool),
        reserveRequest({ ...bet, selections: [selection('LM-05')] }),
      ),
    );

    expect(isFree).toBe(true);
  });

  it('by a settle', async () => {
    const bet = { reserveId: nextReserveId(), playerId: 'p-order-settle' };
    await createPlayer(db.pool, bet.playerId, 10_000n);
    await reserve(reserveServiceFor(pool), reserveRequest(bet));

    const isFree = await closingLockWhileWaiting(bet, () =>
      operationsServiceFor(pool).settle(settleRequest(bet, 'WON', '20.00')),
    );

    expect(isFree).toBe(true);
  });
});
