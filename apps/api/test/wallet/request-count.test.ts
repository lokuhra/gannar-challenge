import { describe, expect, it } from 'vitest';
import { migrate } from '../../db/migrate';
import { createPlayer } from '../db/fixtures';
import { createTestPool, useTestDatabase } from '../db/test-database';
import { useReconciliation } from './reconciliation-helper';
import { nextReserveId, reserve, reserveRequest, reserveServiceFor } from './reserve-helpers';

// T148 (D179): `decisions.request_count` comes from a per-player counter kept with the decision,
// not from counting the player's history under the wallet lock. Same values as before: accepted
// and rejected bets count, replays and conflicts do not, unknown players are counted too.
const db = useTestDatabase();
useReconciliation(db);

const HISTORY = 500;

/** `count` decisions of an hour ago, so the velocity window does not read them. */
async function seedHistory(playerId: string, count: number): Promise<void> {
  await db.pool.query(
    `INSERT INTO decisions (reserve_id, player_id, decision, risk_level, score, explanation,
                            rule_set_version, request_count, timings, created_at)
     SELECT $1 || '-h' || n, $1, 'ACCEPTED', 'LOW', 0, '{}', 1, n, '{}', now() - interval '1 hour'
     FROM generate_series(1, $2::int) AS n`,
    [playerId, count],
  );
}

async function requestCounts(playerId: string): Promise<number[]> {
  const { rows } = await db.pool.query<{ request_count: number }>(
    `SELECT request_count FROM decisions WHERE player_id = $1 AND created_at > now() - interval '1 minute'
     ORDER BY request_count`,
    [playerId],
  );
  return rows.map((row) => row.request_count);
}

const oneTo = (n: number): number[] => Array.from({ length: n }, (_, index) => index + 1);

describe('request count of a decision', () => {
  it('is taken without reading the decision history of the player', async () => {
    await createPlayer(db.pool, 'rc-history', 100_000n);
    await seedHistory('rc-history', HISTORY);
    const session = createTestPool(db.url, 1);
    const tuplesRead = async (): Promise<number> => {
      const { rows } = await session.query<{ n: string }>(
        `SELECT coalesce(seq_tup_read, 0) + coalesce(idx_tup_fetch, 0) AS n
         FROM pg_stat_xact_user_tables WHERE relname = 'decisions'`,
      );
      return Number(rows[0]?.n ?? 0);
    };
    try {
      await session.query('BEGIN');
      const before = await tuplesRead();
      await reserve(reserveServiceFor(session), reserveRequest({ playerId: 'rc-history' }));
      const read = (await tuplesRead()) - before;
      await session.query('COMMIT');
      expect(read).toBeLessThan(HISTORY / 10);
    } finally {
      await session.end();
    }
    expect(await requestCounts('rc-history')).toEqual([HISTORY + 1]);
  });

  it('continues after the backfill of the decisions that already existed', async () => {
    await createPlayer(db.pool, 'rc-backfill', 100_000n);
    // Back to before the counter, however many migrations follow it.
    const { rows } = await db.pool.query<{ steps: number }>(
      `SELECT count(*)::int AS steps FROM pgmigrations
       WHERE id >= (SELECT id FROM pgmigrations WHERE name = '1766016011000_decision-counter')`,
    );
    await migrate(db.url, 'down', rows[0]?.steps);
    await seedHistory('rc-backfill', 7);
    await seedHistory('rc-backfill-unknown', 3);
    await migrate(db.url, 'up');
    const service = reserveServiceFor(db.pool);
    await reserve(service, reserveRequest({ playerId: 'rc-backfill' }));
    await reserve(service, reserveRequest({ playerId: 'rc-backfill-unknown' }));
    expect(await requestCounts('rc-backfill')).toEqual([8]);
    expect(await requestCounts('rc-backfill-unknown')).toEqual([4]);
  });
});

describe('request count: what it counts, also under concurrency', () => {
  it('counts rejected bets and neither replays nor conflicts', async () => {
    await createPlayer(db.pool, 'rc-mixed', 100_000n);
    const service = reserveServiceFor(db.pool);
    const accepted = reserveRequest({ playerId: 'rc-mixed' });
    await reserve(service, accepted);
    await reserve(service, accepted);
    await service.reserve({ ...accepted, stake: '11.00', potentialPayout: '22.00' });
    await reserve(service, reserveRequest({ playerId: 'rc-mixed', stake: '600.00' }));
    await reserve(service, reserveRequest({ playerId: 'rc-mixed' }));
    expect(await requestCounts('rc-mixed')).toEqual([1, 2, 3]);
  });

  it('gives concurrent reserves of one player distinct consecutive numbers', async () => {
    await createPlayer(db.pool, 'rc-known', 100_000n);
    const service = reserveServiceFor(db.pool);
    await Promise.all(
      oneTo(20).map(() => reserve(service, reserveRequest({ playerId: 'rc-known' }))),
    );
    expect(await requestCounts('rc-known')).toEqual(oneTo(20));
  });

  it('also numbers concurrent reserves of an unknown player, which has no wallet lock', async () => {
    const service = reserveServiceFor(db.pool);
    await Promise.all(
      oneTo(40).map(() =>
        reserve(service, reserveRequest({ playerId: 'rc-nobody', reserveId: nextReserveId() })),
      ),
    );
    expect(await requestCounts('rc-nobody')).toEqual(oneTo(40));
  });
});
