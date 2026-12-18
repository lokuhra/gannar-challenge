import { BET_STATES, DECISIONS, REASON_CODES, RISK_LEVELS } from 'contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { createBet, createPlayer, enumValues, PG } from './fixtures';
import { useTestDatabase } from './test-database';

const db = useTestDatabase();

beforeAll(async () => {
  await createPlayer(db.pool, 'bet-p', 100_000n);
});

describe('database enums match the contract', () => {
  it.each([
    ['bet_state', BET_STATES],
    ['risk_level', RISK_LEVELS],
    ['decision_outcome', DECISIONS],
    ['reason_code', REASON_CODES],
  ])('%s', async (typeName, expected) => {
    expect(await enumValues(db.pool, typeName)).toEqual([...expected]);
  });
});

describe('bets: amounts and state', () => {
  it('stores the net liability charged (potential payout - stake)', async () => {
    await createBet(db.pool, {
      reserveId: 'b-1',
      playerId: 'bet-p',
      stake: 1_000n,
      potentialPayout: 3_550n,
    });
    const { rows } = await db.pool.query<{ net_liability: string; state: string }>(
      "SELECT net_liability, state FROM bets WHERE reserve_id = 'b-1'",
    );
    expect(rows[0]).toEqual({ net_liability: '2550', state: 'RESERVED' });
  });

  it('rejects an unknown state', async () => {
    await expect(
      db.pool.query("UPDATE bets SET state = 'PAID' WHERE reserve_id = 'b-1'"),
    ).rejects.toMatchObject({ code: PG.invalidTextRepresentation });
  });

  it('rejects a zero stake and a potential payout below the stake', async () => {
    const zero = { reserveId: 'b-2', playerId: 'bet-p', stake: 0n, potentialPayout: 10n };
    await expect(createBet(db.pool, zero)).rejects.toMatchObject({ code: PG.checkViolation });
    const below = { reserveId: 'b-3', playerId: 'bet-p', stake: 100n, potentialPayout: 99n };
    await expect(createBet(db.pool, below)).rejects.toMatchObject({ code: PG.checkViolation });
  });
});

describe('bets: settlement and shape', () => {
  it('rejects a payout above the potential payout (PAYOUT_EXCEEDS_POTENTIAL backstop)', async () => {
    await createBet(db.pool, {
      reserveId: 'b-4',
      playerId: 'bet-p',
      stake: 100n,
      potentialPayout: 250n,
    });
    await expect(
      db.pool.query(
        "UPDATE bets SET state = 'SETTLED', settle_result = 'WON', payout = 251, settled_at = now() WHERE reserve_id = 'b-4'",
      ),
    ).rejects.toMatchObject({ code: PG.checkViolation });
  });

  it('rejects SETTLED without a result', async () => {
    await createBet(db.pool, {
      reserveId: 'b-5',
      playerId: 'bet-p',
      stake: 100n,
      potentialPayout: 250n,
    });
    await expect(
      db.pool.query(
        "UPDATE bets SET state = 'SETTLED', settled_at = now() WHERE reserve_id = 'b-5'",
      ),
    ).rejects.toMatchObject({ code: PG.checkViolation });
  });

  it('rejects a bet without events', async () => {
    const bet = {
      reserveId: 'b-6',
      playerId: 'bet-p',
      stake: 100n,
      potentialPayout: 250n,
      eventIds: [],
    };
    await expect(createBet(db.pool, bet)).rejects.toMatchObject({ code: PG.checkViolation });
  });
});

describe('event liability counters', () => {
  it('rejects a negative used amount', async () => {
    await expect(
      db.pool.query("INSERT INTO event_liability (event_id, shard, used) VALUES ('ev-1', 0, -1)"),
    ).rejects.toMatchObject({ code: PG.checkViolation });
  });

  it('lets a release subtract exactly what the bet recorded', async () => {
    await createBet(db.pool, {
      reserveId: 'b-7',
      playerId: 'bet-p',
      stake: 500n,
      potentialPayout: 1_700n,
      eventIds: ['ev-2'],
      shard: 0,
    });
    await db.pool.query(
      `INSERT INTO event_liability (event_id, shard, used)
       SELECT unnest(event_ids), liability_shard, net_liability FROM bets WHERE reserve_id = 'b-7'`,
    );
    await db.pool.query(
      `UPDATE event_liability l SET used = l.used - b.net_liability FROM bets b
       WHERE b.reserve_id = 'b-7' AND l.event_id = ANY (b.event_ids) AND l.shard = b.liability_shard`,
    );
    const { rows } = await db.pool.query<{ used: string }>(
      "SELECT used FROM event_liability WHERE event_id = 'ev-2' AND shard = 0",
    );
    expect(rows[0]?.used).toBe('0');
  });

  it('rejects a duplicate (event_id, shard) row', async () => {
    await db.pool.query("INSERT INTO event_liability (event_id, shard) VALUES ('ev-3', 0)");
    await expect(
      db.pool.query("INSERT INTO event_liability (event_id, shard) VALUES ('ev-3', 0)"),
    ).rejects.toMatchObject({ code: PG.uniqueViolation });
  });
});
