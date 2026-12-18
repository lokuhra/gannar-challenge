import { parseMoney, type ReserveRequest } from 'contracts';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestPool, useTestDatabase, type TestDatabase } from '../db/test-database';
import { assertReconciled, useReconciliation } from '../wallet/reconciliation-helper';
import {
  eventLiabilityUsed,
  reserve,
  reserveRequest,
  reserveServiceFor,
  selection,
} from '../wallet/reserve-helpers';
import {
  DEADLOCK,
  SCENARIO_POOL_SIZE,
  createPlayers,
  describeErrors,
  settleAll,
  sqlStates,
  useNaiveVariant,
} from './concurrency-helpers';

// spec 002 CA-3b: concurrent multi-event bets of different players touching the same events in
// different orders never deadlock: every bet gets a decision (no 40P01) and every event counter adds
// up exactly. The real code locks event_liability rows in ascending event_id (D016); the naive
// describe locks them in request order and the same checks must catch the deadlocks.

const BETS = 120;
const EVENTS = ['LOCK-A', 'LOCK-B', 'LOCK-C', 'LOCK-D'] as const;
/** Every bet takes 3 of the 4 events, in a rotating order that differs between neighbours. */
const ORDERS: readonly (readonly number[])[] = [
  [0, 1, 2],
  [2, 1, 0],
  [1, 3, 0],
  [3, 0, 1],
  [0, 2, 3],
  [3, 2, 0],
];

function crossingBets(players: readonly string[]): ReserveRequest[] {
  return players.map((playerId, index) => {
    const order = ORDERS[index % ORDERS.length] ?? [0, 1, 2];
    return reserveRequest({
      playerId,
      stake: '1.00',
      selections: order.map((eventIndex) => selection(EVENTS[eventIndex] ?? 'LOCK-A', '1.50')),
    });
  });
}

/** Fires every crossing bet at once; returns every broken invariant (empty when CA-3b holds). */
async function crossingScenario(
  db: TestDatabase,
  pool: Pool,
  players: readonly string[],
): Promise<string[]> {
  const requests = crossingBets(players);
  const settled = await settleAll(
    requests.map((request) => reserve(reserveServiceFor(pool), request)),
  );
  const problems = describeErrors(settled.errors);
  const deadlocks = sqlStates(settled.errors).filter((code) => code === DEADLOCK).length;
  if (deadlocks > 0) problems.push(`${String(deadlocks)} deadlocks (${DEADLOCK})`);
  const rejected = settled.values.filter((item) => item.decision !== 'ACCEPTED');
  if (rejected.length > 0)
    problems.push(`${String(rejected.length)} bets rejected under ample caps`);

  const accepted = new Set(
    settled.values.filter((item) => item.decision === 'ACCEPTED').map((item) => item.reserveId),
  );
  for (const eventId of EVENTS) {
    const expected = requests
      .filter((request) => accepted.has(request.reserveId))
      .filter((request) => request.selections.some((item) => item.eventId === eventId))
      .reduce(
        (sum, request) => sum + parseMoney(request.potentialPayout) - parseMoney(request.stake),
        0n,
      );
    const used = await eventLiabilityUsed(db.pool, eventId);
    if (used !== expected)
      problems.push(`${eventId} at ${String(used)}, accepted bets add ${String(expected)}`);
  }
  return problems;
}

interface Fixture {
  readonly pool: () => Pool;
  readonly players: () => readonly string[];
}

function useFixture(db: TestDatabase): Fixture {
  let pool: Pool | undefined;
  let players: readonly string[] = [];
  beforeAll(async () => {
    pool = createTestPool(db.url, SCENARIO_POOL_SIZE);
    players = await createPlayers(db.pool, 'mx-', BETS, 100_000n);
  }, 120_000);
  afterAll(async () => {
    await pool?.end();
  });
  return {
    pool: () => {
      if (!pool) throw new Error('scenario pool not ready');
      return pool;
    },
    players: () => players,
  };
}

describe(
  'real implementation: multi-event bets crossing the same events',
  { timeout: 120_000 },
  () => {
    const db = useTestDatabase();
    // spec 003 CA-11: clean reconciliation after every scenario.
    useReconciliation(db);
    const fixture = useFixture(db);

    it('spec 002 CA-3b: 120 bets locking 3 of 4 events in crossing orders never deadlock', async () => {
      expect(await crossingScenario(db, fixture.pool(), fixture.players())).toEqual([]);
      await assertReconciled(db.pool);
    });
  },
);

// conventions/13: proves the checks above detect the bug they guard against.
describe('naive event locks taken in request order (detection)', { timeout: 120_000 }, () => {
  const db = useTestDatabase();
  useNaiveVariant(db, 'naive/t11-unordered-event-locks.sql');
  // Detection speed only: each deadlock otherwise costs the default 1 s before PostgreSQL picks a
  // victim (the full 120-bet run took ~50 s, see the red evidence). Set before the scenario pool
  // opens its connections; the lock order bug is unchanged.
  beforeAll(async () => {
    await db.pool.query(
      `DO $$ BEGIN EXECUTE format('ALTER DATABASE %I SET deadlock_timeout = %L',
                                  current_database(), '100ms'); END $$`,
    );
  });
  const fixture = useFixture(db);

  it('crossing bets deadlock and the checks report the 40P01 victims', async () => {
    const problems = await crossingScenario(db, fixture.pool(), fixture.players().slice(0, 40));

    expect(problems.join('\n')).toMatch(/\d+ deadlocks \(40P01\)/);
  }, 120_000);
});
