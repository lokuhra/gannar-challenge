import type { ReasonCode, ReserveRequest, RuleSet } from 'contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { evaluatePureChecks } from '../../src/wallet/reserve-checks';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import {
  loadRuleSet,
  publishRuleSet,
  reserve,
  reserveRequest,
  reserveServiceFor,
  selection,
  setPlayerLevel,
  type ReserveDraft,
} from '../wallet/reserve-helpers';

// spec 002 CA-1: every hard-limit reason code rejects exactly when its condition holds and passes
// when it does not, at the boundary values of rule set v1.
const db = useTestDatabase();
const RICH_BALANCE = 100_000_000n; // 1,000,000.00
let playerSequence = 0;
let rulesV1: RuleSet;

/** A fresh rich player, so velocity and exposure of earlier cases never leak into the next. */
async function freshPlayer(balanceMinor = RICH_BALANCE): Promise<string> {
  playerSequence += 1;
  const playerId = `hl-${String(playerSequence)}`;
  await createPlayer(db.pool, playerId, balanceMinor);
  return playerId;
}

async function reasonsFor(
  draft: Omit<ReserveDraft, 'playerId'> & { playerId?: string },
): Promise<ReasonCode[]> {
  const playerId = draft.playerId ?? (await freshPlayer());
  const response = await reserve(
    reserveServiceFor(db.pool),
    reserveRequest({ ...draft, playerId }),
  );
  return response.reasonCodes;
}

beforeAll(async () => {
  rulesV1 = await loadRuleSet(db.pool, 1);
});

describe('spec 002 CA-1: stake and payout caps (rule set v1, level LOW)', () => {
  it('STAKE_BELOW_MIN: 0.10 passes, 0.09 rejects', async () => {
    expect(await reasonsFor({ stake: '0.10' })).toEqual([]);
    expect(await reasonsFor({ stake: '0.09' })).toEqual(['STAKE_BELOW_MIN']);
  });

  it('STAKE_ABOVE_MAX: 500.00 passes, 500.01 rejects; live bets cap at 250.00', async () => {
    expect(await reasonsFor({ stake: '500.00' })).toEqual([]);
    expect(await reasonsFor({ stake: '500.01' })).toEqual(['STAKE_ABOVE_MAX']);
    const live = [selection('HL-LIVE', '2.00', { isLive: true })];
    expect(await reasonsFor({ stake: '250.00', selections: live })).toEqual([]);
    expect(await reasonsFor({ stake: '250.01', selections: live })).toEqual(['STAKE_ABOVE_MAX']);
  });

  it('PAYOUT_ABOVE_MAX: 50,000.00 passes, 50,000.01 rejects', async () => {
    const odds100 = [selection('HL-PAY', '100.00')];
    expect(await reasonsFor({ stake: '500.00', selections: odds100 })).toEqual([]);
    // Declared one cent above the exact product: inside the PAYOUT_MISMATCH tolerance.
    expect(
      await reasonsFor({ stake: '500.00', selections: odds100, potentialPayout: '50000.01' }),
    ).toEqual(['PAYOUT_ABOVE_MAX']);
  });
});

describe('spec 002 CA-1: wallet and liability caps (rule set v1, level LOW)', () => {
  it('INSUFFICIENT_FUNDS: stake equal to available passes, one cent more rejects', async () => {
    const playerId = await freshPlayer(10_000n);
    await db.pool.query('UPDATE wallets SET held = 2000 WHERE player_id = $1', [playerId]);
    expect(await reasonsFor({ playerId, stake: '80.01' })).toEqual(['INSUFFICIENT_FUNDS']);
    expect(await reasonsFor({ playerId, stake: '80.00' })).toEqual([]);
  });

  it('PLAYER_EXPOSURE_LIMIT: open net liability exactly at 100,000.00 passes, one cent more rejects', async () => {
    const playerId = await freshPlayer();
    // Each bet adds 10.00 of net liability (10.00 at odds 2.00).
    await db.pool.query('UPDATE wallets SET exposure = 9999000 WHERE player_id = $1', [playerId]);
    expect(await reasonsFor({ playerId })).toEqual([]);
    const other = await freshPlayer();
    await db.pool.query('UPDATE wallets SET exposure = 9999001 WHERE player_id = $1', [other]);
    expect(await reasonsFor({ playerId: other })).toEqual(['PLAYER_EXPOSURE_LIMIT']);
  });

  it('EVENT_LIABILITY_LIMIT: event net liability exactly at 2,000,000.00 passes, one cent more rejects', async () => {
    await db.pool.query(
      `INSERT INTO event_liability (event_id, shard, used) VALUES ('HL-E1', 0, 199999000), ('HL-E2', 0, 199999001)`,
    );
    expect(await reasonsFor({ selections: [selection('HL-E1')] })).toEqual([]);
    expect(await reasonsFor({ selections: [selection('HL-E2')] })).toEqual([
      'EVENT_LIABILITY_LIMIT',
    ]);
  });
});

describe('spec 002 CA-1: velocity and selections', () => {
  it('VELOCITY_LIMIT: the 20th bet in 10 s passes, the 21st rejects', async () => {
    const playerId = await freshPlayer();
    for (let count = 1; count <= 20; count += 1) {
      expect(await reasonsFor({ playerId, stake: '0.10' }), `bet ${String(count)}`).toEqual([]);
    }
    expect(await reasonsFor({ playerId, stake: '0.10' })).toEqual(['VELOCITY_LIMIT']);
  });

  it('TOO_MANY_SELECTIONS: 10 selections pass, 11 reject', async () => {
    const legs = (count: number): ReturnType<typeof selection>[] =>
      Array.from({ length: count }, (_, index) => selection(`HL-ACC-${String(index)}`, '1.10'));
    expect(await reasonsFor({ selections: legs(10) })).toEqual([]);
    expect(await reasonsFor({ selections: legs(11) })).toEqual(['TOO_MANY_SELECTIONS']);
  });

  it('ODDS_OUT_OF_RANGE: 1.01 and 1000.00 pass, 1.00 and 1000.01 reject', async () => {
    expect(await reasonsFor({ selections: [selection('HL-O', '1.01')] })).toEqual([]);
    expect(await reasonsFor({ stake: '0.10', selections: [selection('HL-O', '1000.00')] })).toEqual(
      [],
    );
    expect(await reasonsFor({ selections: [selection('HL-O', '1.00')] })).toEqual([
      'ODDS_OUT_OF_RANGE',
    ]);
    expect(await reasonsFor({ stake: '0.10', selections: [selection('HL-O', '1000.01')] })).toEqual(
      ['ODDS_OUT_OF_RANGE'],
    );
  });

  it('PAYOUT_MISMATCH: one cent off passes, two cents off rejects (both directions)', async () => {
    // 10.00 x 2.00 = 20.00
    expect(await reasonsFor({ potentialPayout: '20.01' })).toEqual([]);
    expect(await reasonsFor({ potentialPayout: '19.99' })).toEqual([]);
    expect(await reasonsFor({ potentialPayout: '20.02' })).toEqual(['PAYOUT_MISMATCH']);
    expect(await reasonsFor({ potentialPayout: '19.98' })).toEqual(['PAYOUT_MISMATCH']);
  });
});

describe('spec 002 CA-1: bet structure and player state', () => {
  it('CURRENCY_MISMATCH: a currency other than the wallet one rejects', async () => {
    expect(await reasonsFor({ currency: 'USD' })).toEqual([]);
    expect(await reasonsFor({ currency: 'EUR' })).toEqual(['CURRENCY_MISMATCH']);
  });

  it('DUPLICATE_SELECTION: same event and market twice rejects; same event, other market is SAME_EVENT_LEGS (T47a)', async () => {
    const twice = [selection('HL-D'), selection('HL-D')];
    expect(await reasonsFor({ selections: twice })).toEqual(['DUPLICATE_SELECTION']);
    const otherMarket = [
      selection('HL-D'),
      selection('HL-D', '2.00', { market: 'Both teams score' }),
    ];
    expect(await reasonsFor({ selections: otherMarket })).toEqual(['SAME_EVENT_LEGS']);
  });

  it('PLAYER_BLOCKED: a stored BLOCKED level or a BLOCKED override rejects', async () => {
    const stored = await freshPlayer();
    await setPlayerLevel(db.pool, stored, 'BLOCKED');
    expect(await reasonsFor({ playerId: stored })).toEqual(['PLAYER_BLOCKED']);
    const overridden = await freshPlayer();
    await setPlayerLevel(db.pool, overridden, 'BLOCKED', true);
    expect(await reasonsFor({ playerId: overridden })).toEqual(['PLAYER_BLOCKED']);
  });

  it('an override below the stored level wins (effective level = override)', async () => {
    const playerId = await freshPlayer();
    await setPlayerLevel(db.pool, playerId, 'BLOCKED');
    await setPlayerLevel(db.pool, playerId, 'LOW', true);
    expect(await reasonsFor({ playerId })).toEqual([]);
  });
});

describe('spec 002 CA-1: the stored level scales the money limits', () => {
  it('MEDIUM (x0.5): max stake 250.00 passes, 250.01 rejects', async () => {
    const playerId = await freshPlayer();
    await setPlayerLevel(db.pool, playerId, 'MEDIUM');
    expect(await reasonsFor({ playerId, stake: '250.00' })).toEqual([]);
    expect(await reasonsFor({ playerId, stake: '250.01' })).toEqual(['STAKE_ABOVE_MAX']);
  });

  it('HIGH (x0.2): max stake 100.00 passes, 100.01 rejects; the decision reports the level', async () => {
    const playerId = await freshPlayer();
    await setPlayerLevel(db.pool, playerId, 'HIGH');
    expect(await reasonsFor({ playerId, stake: '100.00' })).toEqual([]);
    const response = await reserve(
      reserveServiceFor(db.pool),
      reserveRequest({ playerId, stake: '100.01' }),
    );
    expect(response).toMatchObject({ riskLevel: 'HIGH', reasonCodes: ['STAKE_ABOVE_MAX'] });
  });

  it('HIGH (x0.2): player exposure cap is 20,000.00', async () => {
    const playerId = await freshPlayer();
    await setPlayerLevel(db.pool, playerId, 'HIGH');
    await db.pool.query('UPDATE wallets SET exposure = 1999001 WHERE player_id = $1', [playerId]);
    expect(await reasonsFor({ playerId })).toEqual(['PLAYER_EXPOSURE_LIMIT']);
  });
});

// T40a item 5: the limits only `wallet_reserve` applies are scaled by the level inside SQL too.
describe('spec 002 CA-1: level scaling of maxPayout and velocity inside SQL', () => {
  it('MEDIUM (x0.5): max payout 25,000.00 passes, 25,000.01 rejects', async () => {
    const odds100 = [selection('HL-MP-M', '100.00')];
    const playerId = await freshPlayer();
    await setPlayerLevel(db.pool, playerId, 'MEDIUM');
    expect(await reasonsFor({ playerId, stake: '250.00', selections: odds100 })).toEqual([]);
    expect(
      await reasonsFor({
        playerId,
        stake: '250.00',
        selections: odds100,
        potentialPayout: '25000.01',
      }),
    ).toEqual(['PAYOUT_ABOVE_MAX']);
  });

  it('HIGH (x0.2): max payout 10,000.00 passes, 10,000.01 rejects', async () => {
    const odds100 = [selection('HL-MP-H', '100.00')];
    const playerId = await freshPlayer();
    await setPlayerLevel(db.pool, playerId, 'HIGH');
    expect(await reasonsFor({ playerId, stake: '100.00', selections: odds100 })).toEqual([]);
    expect(
      await reasonsFor({
        playerId,
        stake: '100.00',
        selections: odds100,
        potentialPayout: '10000.01',
      }),
    ).toEqual(['PAYOUT_ABOVE_MAX']);
  });

  it.each([
    ['MEDIUM', 10],
    ['HIGH', 4],
  ] as const)(
    '%s: velocity cap is floor(20 x multiplier) = %i bets in 10 s',
    async (level, cap) => {
      const playerId = await freshPlayer();
      await setPlayerLevel(db.pool, playerId, level);
      for (let count = 1; count <= cap; count += 1) {
        expect(await reasonsFor({ playerId, stake: '0.10' }), `bet ${String(count)}`).toEqual([]);
      }
      expect(await reasonsFor({ playerId, stake: '0.10' })).toEqual(['VELOCITY_LIMIT']);
    },
  );
});

/** Shard `wallet_reserve` charges a reserve to with K shards (D016: hash(reserveId) mod K). */
async function shardOf(reserveId: string, shards: number): Promise<number> {
  const { rows } = await db.pool.query<{ shard: number }>(
    'SELECT mod(hashtext($1)::bigint + 2147483648, $2)::int AS shard',
    [reserveId, shards],
  );
  return rows[0]?.shard ?? -1;
}

async function liabilityOf(eventId: string): Promise<bigint> {
  const { rows } = await db.pool.query<{ used: string }>(
    'SELECT coalesce(sum(used), 0)::text AS used FROM event_liability WHERE event_id = $1',
    [eventId],
  );
  return BigInt(rows[0]?.used ?? '0');
}

async function eventLimitOf(reserveId: string): Promise<string | undefined> {
  const { rows } = await db.pool.query<{ limit: string }>(
    `SELECT check_item ->> 'limit' AS limit
     FROM decisions, jsonb_array_elements(explanation -> 'limitChecks') AS check_item
     WHERE reserve_id = $1 AND check_item ->> 'code' = 'EVENT_LIABILITY_LIMIT'`,
    [reserveId],
  );
  return rows[0]?.limit;
}

// T40a item 5: with K shards each shard is capped at floor(scaled cap / K) (spec 002, D016).
describe('spec 002 CA-1/CA-3: event liability per shard is floor(cap x multiplier / K)', () => {
  const SHARDS = 4;
  const SHARDED_VERSION = 2;

  beforeAll(async () => {
    await publishRuleSet(db.pool, SHARDED_VERSION, (rules) => ({
      ...rules,
      eventLiabilityShards: SHARDS,
    }));
  });

  it.each([
    ['LOW', 50_000_000n, '500000.00'],
    ['MEDIUM', 25_000_000n, '250000.00'],
    ['HIGH', 10_000_000n, '100000.00'],
  ] as const)(
    '%s: the shard cap is %s cents; one cent of room short rejects',
    async (level, shardCap, shardCapText) => {
      const playerId = await freshPlayer();
      await setPlayerLevel(db.pool, playerId, level);
      const service = reserveServiceFor(db.pool, SHARDED_VERSION);
      // 10.00 at 2.00: net liability 10.00 = 1000 cents.
      const fits = reserveRequest({ playerId, selections: [selection(`HL-K-${level}-A`)] });
      const short = reserveRequest({ playerId, selections: [selection(`HL-K-${level}-B`)] });
      await db.pool.query(
        `INSERT INTO event_liability (event_id, shard, used) VALUES ($1, $2, $3), ($4, $5, $6)`,
        [
          `HL-K-${level}-A`,
          await shardOf(fits.reserveId, SHARDS),
          (shardCap - 1000n).toString(),
          `HL-K-${level}-B`,
          await shardOf(short.reserveId, SHARDS),
          (shardCap - 999n).toString(),
        ],
      );
      expect((await reserve(service, fits)).reasonCodes).toEqual([]);
      expect(await liabilityOf(`HL-K-${level}-A`)).toBe(shardCap);
      expect(await eventLimitOf(fits.reserveId)).toBe(shardCapText);
      expect((await reserve(service, short)).reasonCodes).toEqual(['EVENT_LIABILITY_LIMIT']);
      expect(await liabilityOf(`HL-K-${level}-B`)).toBe(shardCap - 999n);
      expect(await eventLimitOf(short.reserveId)).toBe(shardCapText);
    },
  );
});

// T40a item 5: a bet on several events is rejected when any one of them is at its cap, and then
// none of its events is charged (all-or-nothing under the ascending row locks, D103).
describe('spec 002 CA-1: a multi-event bet with only one event at its cap', () => {
  const CAP = 200_000_000n; // 2,000,000.00, level LOW, K = 1
  // 10.00 at 2.00 x 1.50 = 30.00: net liability 20.00 = 2000 cents on each event.
  const legs = (first: string, second: string): ReturnType<typeof selection>[] => [
    selection(first, '2.00'),
    selection(second, '1.50'),
  ];

  it('one cent short on one event: rejected, and the other event is not charged', async () => {
    await db.pool.query(`INSERT INTO event_liability (event_id, shard, used) VALUES ($1, 0, $2)`, [
      'HL-ME-FULL',
      (CAP - 2000n + 1n).toString(),
    ]);
    expect(await reasonsFor({ selections: legs('HL-ME-FREE', 'HL-ME-FULL') })).toEqual([
      'EVENT_LIABILITY_LIMIT',
    ]);
    expect(await liabilityOf('HL-ME-FULL')).toBe(CAP - 2000n + 1n);
    expect(await liabilityOf('HL-ME-FREE')).toBe(0n);
  });

  it('exactly at the cap on one event: accepted, and both events are charged once', async () => {
    await db.pool.query(`INSERT INTO event_liability (event_id, shard, used) VALUES ($1, 0, $2)`, [
      'HL-ME-EXACT',
      (CAP - 2000n).toString(),
    ]);
    expect(await reasonsFor({ selections: legs('HL-ME-EXACT', 'HL-ME-OPEN') })).toEqual([]);
    expect(await liabilityOf('HL-ME-EXACT')).toBe(CAP);
    expect(await liabilityOf('HL-ME-OPEN')).toBe(2000n);
  });
});

describe('pure checks (no database)', () => {
  const base = (overrides: Partial<ReserveRequest> = {}): ReserveRequest => ({
    ...reserveRequest({ playerId: 'pure' }),
    ...overrides,
  });

  it('passes a well-formed bet and reports every pure check as passed', () => {
    const result = evaluatePureChecks(base(), rulesV1);
    expect(result.reasonCodes).toEqual([]);
    expect(result.limitChecks.map((check) => check.code)).toEqual(
      expect.arrayContaining([
        'TOO_MANY_SELECTIONS',
        'ODDS_OUT_OF_RANGE',
        'PAYOUT_MISMATCH',
        'DUPLICATE_SELECTION',
      ]),
    );
    expect(result.limitChecks.every((check) => check.isPassed)).toBe(true);
  });

  it('rejects a declared payout below the stake even inside the one-cent tolerance', () => {
    const rules: RuleSet = { ...rulesV1, limits: { ...rulesV1.limits, minOdds: { base: '1.00' } } };
    const request = base({
      stake: '1.00',
      potentialPayout: '0.99',
      selections: [selection('P', '1.00')],
    });
    expect(evaluatePureChecks(request, rules).reasonCodes).toEqual(['PAYOUT_MISMATCH']);
  });

  it('reports each reason once even when several selections break it', () => {
    const request = base({
      stake: '1.00',
      selections: [selection('A', '1.00'), selection('B', '1.00'), selection('A', '1.00')],
      potentialPayout: '1.00',
    });
    expect(evaluatePureChecks(request, rulesV1).reasonCodes).toEqual([
      'ODDS_OUT_OF_RANGE',
      'DUPLICATE_SELECTION',
    ]);
  });
});
