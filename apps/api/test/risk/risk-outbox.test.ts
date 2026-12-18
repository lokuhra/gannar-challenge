import { beforeAll, describe, expect, it } from 'vitest';
import { OUTBOX_MAX_ATTEMPTS, RiskRepository } from '../../src/risk/risk.repository';
import { RiskService } from '../../src/risk/risk.service';
import { OperationsRepository } from '../../src/wallet/operations.repository';
import { OperationsService } from '../../src/wallet/operations.service';
import { ReserveRepository } from '../../src/wallet/reserve.repository';
import { ReserveService } from '../../src/wallet/reserve.service';
import { useTestDatabase } from '../db/test-database';
import { answered, settleRequest } from '../wallet/operations-helpers';
import { fixedRuleSet, reserve, reserveRequest } from '../wallet/reserve-helpers';
import {
  ManualClock,
  PROFILE_RULES_VERSION,
  pointsOf,
  publishProfileRules,
  richPlayer,
  storedRisk,
} from './risk-helpers';

// T56 (D145): the risk event is written inside the money transaction (an outbox row) and applied
// exactly once afterwards, inline or by the sweeper, so a crash between the money commit and the
// counters loses nothing. `crashed` services have no risk engine attached: the process died there.
const db = useTestDatabase();

beforeAll(async () => {
  await publishProfileRules(db.pool);
});

function setup(): {
  risk: RiskService;
  live: ReserveService;
  crashed: ReserveService;
  liveOps: OperationsService;
  crashedOps: OperationsService;
} {
  const clock = new ManualClock();
  const ruleSets = fixedRuleSet(db.pool, PROFILE_RULES_VERSION);
  const risk = new RiskService(new RiskRepository(db.pool), ruleSets, clock);
  return {
    risk,
    live: new ReserveService(new ReserveRepository(db.pool), ruleSets, risk),
    crashed: new ReserveService(new ReserveRepository(db.pool), ruleSets),
    liveOps: new OperationsService(new OperationsRepository(db.pool), risk),
    crashedOps: new OperationsService(new OperationsRepository(db.pool)),
  };
}

async function stakeSample(playerId: string): Promise<number> {
  const { rows } = await db.pool.query<{ n: number }>(
    `SELECT coalesce((counters ->> 'stakeSample')::int, 0) AS n FROM player_risk WHERE player_id = $1`,
    [playerId],
  );
  return rows[0]?.n ?? 0;
}

async function settledCount(playerId: string): Promise<number> {
  const { rows } = await db.pool.query<{ n: number }>(
    `SELECT jsonb_array_length(counters -> 'settled') AS n FROM player_risk WHERE player_id = $1`,
    [playerId],
  );
  return rows[0]?.n ?? 0;
}

async function pending(playerId: string): Promise<string[]> {
  const { rows } = await db.pool.query<{ kind: string }>(
    'SELECT kind FROM risk_outbox WHERE player_id = $1 ORDER BY id',
    [playerId],
  );
  return rows.map((row) => row.kind);
}

describe('a crash between the money commit and the risk counters loses nothing', () => {
  it('a reserve decided and then lost is counted by the sweeper', async () => {
    const { risk, crashed } = setup();
    const player = await richPlayer(db.pool, 'ob-res');
    await reserve(crashed, reserveRequest({ playerId: player }));
    expect(await pending(player)).toEqual(['RESERVE']);
    expect(await stakeSample(player)).toBe(0);
    expect(await risk.drainOutbox(0)).toBe(1);
    expect(await stakeSample(player)).toBe(1);
    expect(await pending(player)).toEqual([]);
  });

  it('a rejected reserve is counted too', async () => {
    const { risk, crashed } = setup();
    const player = await richPlayer(db.pool, 'ob-rej');
    const response = await reserve(crashed, reserveRequest({ playerId: player, stake: '0.01' }));
    expect(response.decision).toBe('REJECTED');
    await risk.drainOutbox(0);
    expect(await stakeSample(player)).toBe(1);
    const { rows } = await db.pool.query<{ recent: number[] }>(
      `SELECT counters -> 'recent' AS recent FROM player_risk WHERE player_id = $1`,
      [player],
    );
    expect((rows[0]?.recent[0] ?? 0) & 4).toBeGreaterThan(0); // REJECTED flag
  });

  it('a settle applied and then lost is counted by the sweeper', async () => {
    const { risk, live, crashedOps } = setup();
    const player = await richPlayer(db.pool, 'ob-set');
    const request = reserveRequest({ playerId: player });
    await reserve(live, request);
    answered(await crashedOps.settle(settleRequest(request, 'LOST', '0.00')));
    expect(await pending(player)).toEqual(['SETTLE']);
    expect(await settledCount(player)).toBe(0);
    await risk.drainOutbox(0);
    expect(await settledCount(player)).toBe(1);
    expect(await pending(player)).toEqual([]);
  });
});

describe('every event is counted exactly once', () => {
  it('the inline update empties its outbox row, and a repeated update changes nothing', async () => {
    const { risk, live, liveOps } = setup();
    const player = await richPlayer(db.pool, 'ob-once');
    const request = reserveRequest({ playerId: player });
    await reserve(live, request);
    expect(await pending(player)).toEqual([]);
    expect(await stakeSample(player)).toBe(1);
    await risk.reserveDecided(request); // a retry after an ambiguous commit
    await risk.drainOutbox(0);
    expect(await stakeSample(player)).toBe(1);
    answered(await liveOps.settle(settleRequest(request, 'LOST', '0.00')));
    await risk.settled(settleRequest(request, 'LOST', '0.00'));
    expect(await settledCount(player)).toBe(1);
  });

  it('two sweepers at once count each event once', async () => {
    const { risk, crashed } = setup();
    const player = await richPlayer(db.pool, 'ob-race');
    for (let i = 0; i < 6; i += 1) await reserve(crashed, reserveRequest({ playerId: player }));
    const [a, b] = await Promise.all([risk.drainOutbox(0), risk.drainOutbox(0)]);
    expect(a + b).toBe(6);
    expect(await stakeSample(player)).toBe(6);
  });

  it('a replayed reserve is not a new event', async () => {
    const { risk, crashed } = setup();
    const player = await richPlayer(db.pool, 'ob-replay');
    const request = reserveRequest({ playerId: player });
    await reserve(crashed, request);
    await reserve(crashed, request);
    expect(await pending(player)).toEqual(['RESERVE']);
    await risk.drainOutbox(0);
    expect(await stakeSample(player)).toBe(1);
  });

  it('only rows older than the minimum age are swept (the inline update gets its chance first)', async () => {
    const { risk, crashed } = setup();
    const player = await richPlayer(db.pool, 'ob-age');
    await reserve(crashed, reserveRequest({ playerId: player }));
    expect(await risk.drainOutbox(60_000)).toBe(0);
    expect(await pending(player)).toEqual(['RESERVE']);
  });
});

// T56a (review of T56): swept events keep the time of the bet, a poison row blocks nobody, claims
// skip locked rows, the pending query can use its index, and the wrappers keep inserting the row.
async function dbNowMs(): Promise<number> {
  const { rows } = await db.pool.query<{ ms: string }>(
    'SELECT (extract(epoch FROM now()) * 1000)::bigint AS ms',
  );
  return Number(rows[0]?.ms);
}

describe('a swept event keeps the time of the bet', () => {
  it('a backlog applied late is not a burst; the same backlog bunched in time is', async () => {
    const ruleSets = fixedRuleSet(db.pool, PROFILE_RULES_VERSION);
    const risk = new RiskService(
      new RiskRepository(db.pool),
      ruleSets,
      new ManualClock(await dbNowMs()),
    );
    const crashed = new ReserveService(new ReserveRepository(db.pool), ruleSets);
    const spaced = await richPlayer(db.pool, 'ob-late');
    const bunched = await richPlayer(db.pool, 'ob-bunch');
    for (let i = 0; i < 12; i += 1) {
      await reserve(crashed, reserveRequest({ playerId: spaced }));
      await reserve(crashed, reserveRequest({ playerId: bunched }));
    }
    // The twelve bets of `spaced` were placed one minute apart, an hour ago.
    await db.pool.query(
      `UPDATE risk_outbox o SET created_at = now() - make_interval(secs => 3600 + 60 * (12 - r.n))
       FROM (SELECT id, row_number() OVER (ORDER BY id) AS n FROM risk_outbox WHERE player_id = $1) r
       WHERE o.id = r.id`,
      [spaced],
    );
    await risk.drainOutbox(0);
    expect(pointsOf(await storedRisk(db.pool, bunched), 'BURST_CADENCE')).toBeGreaterThan(0);
    expect(pointsOf(await storedRisk(db.pool, spaced), 'BURST_CADENCE')).toBe(0);
  });
});

describe('a poison row blocks nobody', () => {
  it('is retried a bounded number of times, then moved to the dead letters; the rows after it apply', async () => {
    const { risk, crashed } = setup();
    const player = await richPlayer(db.pool, 'ob-poison');
    await db.pool.query(
      `INSERT INTO risk_outbox (kind, reserve_id, player_id, payload)
       VALUES ('RESERVE', 'poison-1', $1, '{"bad": true}'::jsonb)`,
      [player],
    );
    await reserve(crashed, reserveRequest({ playerId: player }));
    expect(await risk.drainOutbox(0)).toBe(1); // the good row behind the poison one
    expect(await stakeSample(player)).toBe(1);
    for (let attempt = 1; attempt < OUTBOX_MAX_ATTEMPTS; attempt += 1) await risk.drainOutbox(0);
    expect(await pending(player)).toEqual([]);
    const dead = await db.pool.query<{ attempts: number; last_error: string }>(
      `SELECT attempts, last_error FROM risk_outbox_dead WHERE reserve_id = 'poison-1'`,
    );
    expect(dead.rows).toHaveLength(1);
    expect(dead.rows[0]?.attempts).toBe(OUTBOX_MAX_ATTEMPTS);
    expect(dead.rows[0]?.last_error).not.toBe('');
  });
});

describe('claims, races and guards', () => {
  it('the inline update and the sweeper racing on one row count it once', async () => {
    const { risk, crashed } = setup();
    const player = await richPlayer(db.pool, 'ob-inline-race');
    const request = reserveRequest({ playerId: player });
    await reserve(crashed, request);
    await Promise.all([risk.reserveDecided(request), risk.drainOutbox(0)]);
    expect(await stakeSample(player)).toBe(1);
    expect(await pending(player)).toEqual([]);
  });

  it('a rollback after the claim leaves the row in place', async () => {
    const { crashed } = setup();
    const player = await richPlayer(db.pool, 'ob-rollback');
    const request = reserveRequest({ playerId: player });
    await reserve(crashed, request);
    await expect(
      new RiskRepository(db.pool).inTransaction(async (transaction) => {
        expect(await transaction.claimOutbox('RESERVE', request.reserveId)).toBeDefined();
        throw new Error('the update failed after the claim');
      }),
    ).rejects.toThrow('after the claim');
    expect(await pending(player)).toEqual(['RESERVE']);
  });

  it('a row locked by another claimer is skipped, not waited for', async () => {
    const { crashed } = setup();
    const player = await richPlayer(db.pool, 'ob-skip');
    const request = reserveRequest({ playerId: player });
    await reserve(crashed, request);
    const holder = await db.pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query(`DELETE FROM risk_outbox WHERE reserve_id = $1`, [request.reserveId]);
      const started = Date.now();
      const claimed = await new RiskRepository(db.pool).inTransaction((transaction) =>
        transaction.claimOutbox('RESERVE', request.reserveId),
      );
      expect(claimed).toBeUndefined();
      expect(Date.now() - started).toBeLessThan(2_000);
      await holder.query('ROLLBACK');
    } finally {
      holder.release();
    }
    expect(await pending(player)).toEqual(['RESERVE']);
  });
});

describe('guards of the outbox', () => {
  it('a replay after the row was applied adds nothing', async () => {
    const { live } = setup();
    const player = await richPlayer(db.pool, 'ob-after');
    const request = reserveRequest({ playerId: player });
    await reserve(live, request);
    await reserve(live, request);
    expect(await pending(player)).toEqual([]);
    expect(await stakeSample(player)).toBe(1);
  });

  it('wallet_reserve and wallet_settle still insert the outbox row (a later CREATE OR REPLACE cannot drop it silently)', async () => {
    for (const signature of ['wallet_reserve(jsonb)', 'wallet_settle(jsonb,text)']) {
      const { rows } = await db.pool.query<{ def: string }>(
        `SELECT pg_get_functiondef($1::regprocedure) AS def`,
        [signature],
      );
      expect(rows[0]?.def, signature).toContain('INSERT INTO risk_outbox');
    }
  });

  it('the pending query can use the created_at index and the table is tuned as a queue', async () => {
    await db.pool.query('SET enable_seqscan = off');
    const { rows } = await db.pool.query<Record<string, string>>(
      `EXPLAIN SELECT kind, reserve_id FROM risk_outbox
       WHERE created_at < now() - interval '3 seconds' ORDER BY created_at, id LIMIT 100`,
    );
    await db.pool.query('RESET enable_seqscan');
    expect(rows.map((row) => Object.values(row)[0]).join('\n')).toContain(
      'risk_outbox_created_idx',
    );
    const options = await db.pool.query<{ reloptions: string[] }>(
      `SELECT reloptions FROM pg_class WHERE relname = 'risk_outbox'`,
    );
    expect(options.rows[0]?.reloptions).toContain('autovacuum_vacuum_scale_factor=0');
  });
});
