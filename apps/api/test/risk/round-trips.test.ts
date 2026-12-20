import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RiskRepository } from '../../src/risk/risk.repository';
import { RiskService } from '../../src/risk/risk.service';
import { OperationsRepository } from '../../src/wallet/operations.repository';
import { OperationsService } from '../../src/wallet/operations.service';
import { ReserveRepository } from '../../src/wallet/reserve.repository';
import { ReserveService } from '../../src/wallet/reserve.service';
import { createTestPool, useTestDatabase } from '../db/test-database';
import { answered, settleRequest } from '../wallet/operations-helpers';
import { fixedRuleSet, reserve, reserveRequest } from '../wallet/reserve-helpers';
import {
  ManualClock,
  PROFILE_RULES_VERSION,
  levelHistory,
  publishProfileRules,
  richPlayer,
  storedRisk,
} from './risk-helpers';

// T147: the risk update of one event costs two messages to PostgreSQL (open: BEGIN, claim, lock and
// reads; close: save, history and COMMIT), with the same atomicity as one statement per step.
const db = useTestDatabase();

/** Every message the risk engine sends: one `client.query` is one round trip. */
const sent: string[] = [];
let counted: Pool | undefined;

function countedPool(): Pool {
  if (counted) return counted;
  counted = createTestPool(db.url, 1);
  counted.on('connect', (client) => {
    const query = client.query.bind(client) as (...args: unknown[]) => unknown;
    client.query = ((...args: unknown[]) => {
      sent.push(String(args[0]));
      return query(...args);
    }) as typeof client.query;
  });
  return counted;
}

beforeAll(async () => {
  await publishProfileRules(db.pool);
});

afterAll(async () => {
  await counted?.end();
});

/** Wallet services with no risk engine attached, so every event stays pending in the outbox. */
function setup(): { risk: RiskService; reserves: ReserveService; operations: OperationsService } {
  const ruleSets = fixedRuleSet(db.pool, PROFILE_RULES_VERSION);
  return {
    risk: new RiskService(new RiskRepository(countedPool()), ruleSets, new ManualClock()),
    reserves: new ReserveService(new ReserveRepository(db.pool), ruleSets),
    operations: new OperationsService(new OperationsRepository(db.pool)),
  };
}

async function messagesOf(update: () => Promise<void>): Promise<number> {
  sent.length = 0;
  await update();
  return sent.length;
}

async function pendingCount(playerId: string): Promise<number> {
  const { rows } = await db.pool.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM risk_outbox WHERE player_id = $1',
    [playerId],
  );
  return rows[0]?.n ?? 0;
}

/** A player stored as HIGH whose cool-down is long over: the next event writes a history row. */
async function cooledDownPlayer(prefix: string): Promise<string> {
  const player = await richPlayer(db.pool, prefix);
  await db.pool.query(
    `INSERT INTO player_risk (player_id, level, below_threshold_since)
     VALUES ($1, 'HIGH', '2000-01-01T00:00:00Z')`,
    [player],
  );
  return player;
}

describe('round trips of one risk update', () => {
  it('an accepted reserve takes two', async () => {
    const { risk, reserves } = setup();
    const request = reserveRequest({ playerId: await richPlayer(db.pool, 'rt-acc') });
    const response = await reserve(reserves, request);
    expect(await messagesOf(() => risk.reserveDecided(request))).toBe(2);
    expect(response.decision).toBe('ACCEPTED');
    expect(await pendingCount(request.playerId)).toBe(0);
  });

  it('a rejected reserve takes two', async () => {
    const { risk, reserves } = setup();
    const player = await richPlayer(db.pool, 'rt-rej');
    const request = reserveRequest({ playerId: player, stake: '0.01' });
    await reserve(reserves, request);
    expect(await messagesOf(() => risk.reserveDecided(request))).toBe(2);
    expect(await pendingCount(player)).toBe(0);
  });

  it('a settlement takes two', async () => {
    const { risk, reserves, operations } = setup();
    const request = reserveRequest({ playerId: await richPlayer(db.pool, 'rt-set') });
    await reserve(reserves, request);
    await risk.reserveDecided(request);
    const settle = settleRequest(request, 'WON', request.potentialPayout);
    answered(await operations.settle(settle));
    expect(await messagesOf(() => risk.settled(settle))).toBe(2);
    expect(await pendingCount(request.playerId)).toBe(0);
  });

  it('a level change and its history row still take two', async () => {
    const { risk, reserves } = setup();
    const player = await cooledDownPlayer('rt-hist');
    const request = reserveRequest({ playerId: player });
    await reserve(reserves, request);
    expect(await messagesOf(() => risk.reserveDecided(request))).toBe(2);
    expect((await storedRisk(db.pool, player)).level).toBe('LOW');
    expect(await levelHistory(db.pool, player)).toMatchObject([
      { fromLevel: 'HIGH', toLevel: 'LOW', cause: 'COOLDOWN' },
    ]);
  });

  it('an event already applied takes two', async () => {
    const { risk, reserves } = setup();
    const request = reserveRequest({ playerId: await richPlayer(db.pool, 'rt-done') });
    await reserve(reserves, request);
    await risk.reserveDecided(request);
    expect(await messagesOf(() => risk.reserveDecided(request))).toBe(2);
  });
});

describe('atomicity of the two messages', () => {
  it('a failure in the last message leaves the event, the counters and the level as they were', async () => {
    const { risk, reserves } = setup();
    const player = await cooledDownPlayer('rt-atom');
    const request = reserveRequest({ playerId: player });
    await reserve(reserves, request);
    await db.pool.query(
      `CREATE FUNCTION refuse_history() RETURNS trigger LANGUAGE plpgsql AS
         $$ BEGIN RAISE EXCEPTION 'history refused'; END $$;
       CREATE TRIGGER refuse_history BEFORE INSERT ON player_level_history
         FOR EACH ROW EXECUTE FUNCTION refuse_history();`,
    );
    try {
      await expect(risk.reserveDecided(request)).rejects.toThrow('history refused');
      expect(await pendingCount(player)).toBe(1);
      expect((await storedRisk(db.pool, player)).level).toBe('HIGH');
    } finally {
      await db.pool.query(
        'DROP TRIGGER refuse_history ON player_level_history; DROP FUNCTION refuse_history()',
      );
    }
    // The same pooled connection is usable again and the event applies exactly once.
    await risk.reserveDecided(request);
    expect(await pendingCount(player)).toBe(0);
    expect((await storedRisk(db.pool, player)).level).toBe('LOW');
  });
});
