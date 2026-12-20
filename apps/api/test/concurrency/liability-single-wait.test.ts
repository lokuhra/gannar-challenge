import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestPool, useTestDatabase } from '../db/test-database';

// spec 002 CA-3 (T127, D168): a reserve on existing counters queues once, on their row locks.
// `INSERT ... ON CONFLICT DO NOTHING` of an existing row that another transaction is updating also
// waits for that transaction: a second wait per reserve, ahead of the lock queue, on a hot event.
const db = useTestDatabase();
const BLOCKED_POLL_MS = 20;
const BLOCKED_POLLS = 250;
/** SQLSTATE lock_not_available, raised by `FOR UPDATE NOWAIT` on a locked row. */
const LOCK_NOT_AVAILABLE = '55P03';

let pool: Pool;

beforeAll(() => {
  pool = createTestPool(db.url, 3);
});

afterAll(async () => {
  await pool.end();
});

/** Resolves once the backend `pid` waits for another transaction. */
async function untilBlocked(pid: number): Promise<void> {
  for (let poll = 0; poll < BLOCKED_POLLS; poll += 1) {
    const { rows } = await db.pool.query<{ blocked: boolean }>(
      'SELECT cardinality(pg_blocking_pids($1)) > 0 AS blocked',
      [pid],
    );
    if (rows[0]?.blocked === true) return;
    await new Promise((resolve) => setTimeout(resolve, BLOCKED_POLL_MS));
  }
  throw new Error('the reserve never blocked');
}

describe('spec 002 CA-3: one wait per reserve on shared event counters', () => {
  it('a reserve behind a writer waits at the row lock, holding its earlier events', async () => {
    await db.pool.query(
      "INSERT INTO event_liability (event_id, shard) VALUES ('LK-A', 0), ('LK-B', 0)",
    );
    const writer = await pool.connect();
    const reserve = await pool.connect();
    let inFlight: Promise<unknown> = Promise.resolve();
    try {
      await writer.query('BEGIN');
      await writer.query("UPDATE event_liability SET used = used + 1 WHERE event_id = 'LK-B'");
      const pid = await reserve.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
      const pending = reserve.query<{ highest_used: string; is_applied: boolean }>(
        "SELECT * FROM reserve_event_liability(ARRAY['LK-A', 'LK-B'], 0::smallint, 100, 1000)",
      );
      inFlight = pending.catch(() => undefined);
      await untilBlocked(pid.rows[0]?.pid ?? 0);

      // The reserve already owns LK-A: it is in the row-lock queue of LK-B, not before it.
      await expect(
        db.pool.query("SELECT 1 FROM event_liability WHERE event_id = 'LK-A' FOR UPDATE NOWAIT"),
      ).rejects.toMatchObject({ code: LOCK_NOT_AVAILABLE });

      await writer.query('COMMIT');
      // The cap check sees the writer's committed value.
      expect((await pending).rows[0]).toMatchObject({ is_applied: true, highest_used: '101' });
    } finally {
      await writer.query('ROLLBACK');
      await inFlight;
      writer.release();
      reserve.release();
    }
  });
});
