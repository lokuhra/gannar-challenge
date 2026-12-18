import { beforeAll, describe, expect, it } from 'vitest';
import { RiskRepository } from '../../src/risk/risk.repository';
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
  publishProfileRules,
  richPlayer,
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
