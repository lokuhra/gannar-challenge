import { parseMoney, type ReserveRequest, type ReserveResponse } from 'contracts';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestPool, useTestDatabase, type TestDatabase } from '../db/test-database';
import { assertReconciled, useReconciliation } from '../wallet/reconciliation-helper';
import {
  eventLiabilityUsed,
  publishRuleSet,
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
  reconciliationViolations,
  settleAll,
  sqlStates,
  useNaiveVariant,
} from './concurrency-helpers';

// spec 002 CA-3: concurrent bets of many players on one event never take the event liability above
// its cap, not even by 1 cent, with K = 1 and with K = 4 shards (each capped at floor(cap / K),
// D016), and no request dies in a deadlock. Different players hold different wallet locks, so the
// event_liability row lock and the conditional update are the only arbiters; the naive describe
// removes them and the same checks must catch it.

const BETS = 200;
const CAP = 10_000n;
/** Rule set 2: event liability cap 100.00, K = 1. Rule set 3: the same cap over K = 4 shards. */
const SINGLE_SHARD_VERSION = 2;
const FOUR_SHARDS_VERSION = 3;
const SHARDS = 4n;
/** Stakes at odds 2.00, so each bet's net liability equals its stake; 0.10 is the minimum stake. */
const STAKES = ['3.33', '2.50', '1.17', '0.10'] as const;

async function publishCapRuleSets(pool: Pool): Promise<void> {
  for (const [version, shards] of [
    [SINGLE_SHARD_VERSION, 1],
    [FOUR_SHARDS_VERSION, Number(SHARDS)],
  ] as const) {
    await publishRuleSet(pool, version, (rules) => ({
      ...rules,
      eventLiabilityShards: shards,
      limits: { ...rules.limits, eventLiability: { base: '100.00' } },
    }));
  }
}

function hotEventBets(players: readonly string[], eventId: string): ReserveRequest[] {
  return players.map((playerId, index) =>
    reserveRequest({
      playerId,
      stake: STAKES[index % STAKES.length] ?? '1.00',
      selections: [selection(eventId, '2.00')],
    }),
  );
}

function netOf(request: ReserveRequest): bigint {
  return parseMoney(request.potentialPayout) - parseMoney(request.stake);
}

interface CapScenario {
  readonly version: number;
  readonly eventId: string;
  readonly players: readonly string[];
}

/** Fires one bet per player on the hot event at once; returns every broken invariant. */
async function capScenario(db: TestDatabase, pool: Pool, scenario: CapScenario): Promise<string[]> {
  const requests = hotEventBets(scenario.players, scenario.eventId);
  const service = reserveServiceFor(pool, scenario.version);
  const settled = await settleAll(requests.map((request) => reserve(service, request)));
  const problems = describeErrors(settled.errors);
  const deadlocks = sqlStates(settled.errors).filter((code) => code === DEADLOCK).length;
  if (deadlocks > 0) problems.push(`${String(deadlocks)} deadlocks`);

  const byId = new Map(requests.map((request) => [request.reserveId, request]));
  const acceptedIds = new Set(
    settled.values.filter((item) => item.decision === 'ACCEPTED').map((item) => item.reserveId),
  );
  const acceptedNet = requests
    .filter((request) => acceptedIds.has(request.reserveId))
    .reduce((sum, request) => sum + netOf(request), 0n);
  const used = await eventLiabilityUsed(db.pool, scenario.eventId);
  if (used > CAP) problems.push(`event liability ${String(used)} above cap ${String(CAP)}`);
  if (used !== acceptedNet) {
    problems.push(
      `event liability ${String(used)}, accepted bets add up to ${String(acceptedNet)}`,
    );
  }
  problems.push(...wrongRejections(settled.values));
  if (scenario.version === SINGLE_SHARD_VERSION) {
    problems.push(...falseRejections(settled.values, byId, CAP - used));
  }
  return problems;
}

function wrongRejections(responses: readonly ReserveResponse[]): string[] {
  return responses
    .filter(
      (item) => item.decision === 'REJECTED' && item.reasonCodes.join() !== 'EVENT_LIABILITY_LIMIT',
    )
    .map((item) => `${item.reserveId} rejected for ${item.reasonCodes.join()}`);
}

/**
 * K = 1: `used` only grows, so a bet rejected for the cap must not fit even in the room left at the
 * end; one that would fit was refused without reason (the cap check read a wrong value).
 */
function falseRejections(
  responses: readonly ReserveResponse[],
  byId: ReadonlyMap<string, ReserveRequest>,
  room: bigint,
): string[] {
  return responses
    .filter((item) => item.decision === 'REJECTED')
    .filter((item) => {
      const request = byId.get(item.reserveId);
      return request !== undefined && netOf(request) <= room;
    })
    .map((item) => `${item.reserveId} rejected although ${String(room)} cents of room were left`);
}

/** Per-shard cap of K = 4: every shard within floor(cap / K). */
async function shardProblems(pool: Pool, eventId: string): Promise<string[]> {
  const { rows } = await pool.query<{ shard: number; used: string }>(
    'SELECT shard, used::text AS used FROM event_liability WHERE event_id = $1 ORDER BY shard',
    [eventId],
  );
  return rows
    .filter((row) => BigInt(row.used) > CAP / SHARDS)
    .map((row) => `shard ${String(row.shard)} at ${row.used}, above ${String(CAP / SHARDS)}`);
}

interface Fixture {
  readonly pool: () => Pool;
  readonly players: (prefix: 'k1-' | 'k4-') => readonly string[];
}

/** Rule sets, 2 x 200 players and a scenario pool of SCENARIO_POOL_SIZE connections. */
function useFixture(db: TestDatabase): Fixture {
  let pool: Pool | undefined;
  const players = new Map<string, readonly string[]>();
  beforeAll(async () => {
    pool = createTestPool(db.url, SCENARIO_POOL_SIZE);
    await publishCapRuleSets(db.pool);
    for (const prefix of ['k1-', 'k4-']) {
      players.set(prefix, await createPlayers(db.pool, prefix, BETS, 100_000n));
    }
  }, 120_000);
  afterAll(async () => {
    await pool?.end();
  });
  return {
    pool: () => {
      if (!pool) throw new Error('scenario pool not ready');
      return pool;
    },
    players: (prefix) => players.get(prefix) ?? [],
  };
}

describe(
  'real implementation: concurrent bets on one event against the liability cap',
  { timeout: 120_000 },
  () => {
    const db = useTestDatabase();
    // spec 003 CA-11: clean reconciliation after every scenario.
    useReconciliation(db);
    const fixture = useFixture(db);

    it('spec 002 CA-3, K = 1: 200 bets never take the event above the cap by even 1 cent, no deadlock', async () => {
      const scenario = {
        version: SINGLE_SHARD_VERSION,
        eventId: 'HOT-K1',
        players: fixture.players('k1-'),
      };

      expect(await capScenario(db, fixture.pool(), scenario)).toEqual([]);
      expect(await eventLiabilityUsed(db.pool, 'HOT-K1')).toBeLessThanOrEqual(CAP);
      await assertReconciled(db.pool);
    });

    it('spec 002 CA-3, K = 4: every shard within floor(cap / 4), their sum within the cap, no deadlock', async () => {
      const scenario = {
        version: FOUR_SHARDS_VERSION,
        eventId: 'HOT-K4',
        players: fixture.players('k4-'),
      };

      expect(await capScenario(db, fixture.pool(), scenario)).toEqual([]);
      expect(await shardProblems(db.pool, 'HOT-K4')).toEqual([]);
      await assertReconciled(db.pool);
    });
  },
);

// conventions/13: proves the checks above detect the bug they guard against.
describe(
  'naive event liability without row lock or conditional update (detection)',
  { timeout: 120_000 },
  () => {
    const db = useTestDatabase();
    useNaiveVariant(db, 'naive/t11-no-liability-lock.sql');
    const fixture = useFixture(db);

    it('K = 1: the event ends above the cap and the checks and reconciliation report it', async () => {
      const scenario = {
        version: SINGLE_SHARD_VERSION,
        eventId: 'HOT-K1',
        players: fixture.players('k1-'),
      };

      const problems = await capScenario(db, fixture.pool(), scenario);

      expect(problems.join('\n')).toMatch(/event liability \d+ above cap 10000/);
      expect(await reconciliationViolations(db.pool)).toContain('EVENT_LIABILITY_ABOVE_CAP');
    });

    it('K = 4: shards end above floor(cap / 4) and the checks report it', async () => {
      const scenario = {
        version: FOUR_SHARDS_VERSION,
        eventId: 'HOT-K4',
        players: fixture.players('k4-'),
      };

      await capScenario(db, fixture.pool(), scenario);

      expect((await shardProblems(db.pool, 'HOT-K4')).join('\n')).toMatch(/above 2500/);
    });
  },
);
