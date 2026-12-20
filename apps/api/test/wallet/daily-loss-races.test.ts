import { readdirSync } from 'node:fs';
import type { ReserveRequest } from 'contracts';
import type { PoolClient } from 'pg';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, migrate } from '../../db/migrate';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import {
  acceptedBet,
  debitRequest,
  expectReconciled,
  operationsServiceFor,
  parked,
  settleRequest,
} from './operations-helpers';
import {
  nextReserveId,
  publishRuleSet,
  reserve,
  reserveRequest,
  reserveServiceFor,
  setPlayerLevel,
} from './reserve-helpers';

// T139: findings of the review of T135 (spec 002 CA-9, D172).
const db = useTestDatabase({ keepDemoAccounts: true });
/** Rule set 2: daily net loss limit 30.00 (HIGH 6.00), velocity out of the way. */
const SMALL = 2;
let playerSequence = 0;

async function freshPlayer(): Promise<string> {
  const { rowCount } = await db.pool.query('SELECT 1 FROM rule_sets WHERE version = $1', [SMALL]);
  if (rowCount === 0) {
    await publishRuleSet(db.pool, SMALL, (rules) => ({
      ...rules,
      limits: {
        ...rules.limits,
        dailyNetLoss: { base: '30.00' },
        velocityPer10s: { base: '1000' },
      },
    }));
  }
  playerSequence += 1;
  const playerId = `dr-${String(playerSequence)}`;
  await createPlayer(db.pool, playerId, 100_000n);
  return playerId;
}

const service = (): ReturnType<typeof reserveServiceFor> => reserveServiceFor(db.pool, SMALL);
const operations = (): ReturnType<typeof operationsServiceFor> => operationsServiceFor(db.pool);

async function dailyNet(playerId: string): Promise<{ day: string; net: string }[]> {
  const { rows } = await db.pool.query<{ day: string; net: string }>(
    'SELECT day::text, net::text FROM player_daily_loss WHERE player_id = $1 ORDER BY day',
    [playerId],
  );
  return rows;
}

/** Waits until a reserve of this database is blocked on a lock. */
async function untilReserveWaits(): Promise<void> {
  await expect
    .poll(
      async () => {
        const { rowCount } = await db.pool.query(
          `SELECT 1 FROM pg_stat_activity WHERE datname = current_database()
             AND wait_event_type = 'Lock' AND query LIKE '%wallet_reserve%'`,
        );
        return rowCount;
      },
      { timeout: 5000, interval: 10 },
    )
    .toBeGreaterThan(0);
}

/**
 * Runs `request` while another transaction holds its operations key, changes the player level
 * while the reserve waits there, then lets the reserve go on.
 */
async function reserveAcrossLevelChange(
  request: ReserveRequest,
  level: 'LOW' | 'HIGH',
): Promise<Awaited<ReturnType<typeof reserve>>> {
  const blocker: PoolClient = await db.pool.connect();
  try {
    await blocker.query('BEGIN');
    await blocker.query(
      `INSERT INTO operations (operation, reserve_id, payload_hash) VALUES ('RESERVE', $1, sha256('blocker'))`,
      [request.reserveId],
    );
    const pending = reserve(service(), request);
    await untilReserveWaits();
    await setPlayerLevel(db.pool, request.playerId, level);
    await blocker.query('ROLLBACK');
    return await pending;
  } finally {
    blocker.release();
  }
}

async function dailyCheck(decisionId: string): Promise<unknown> {
  const { rows } = await db.pool.query<{ checks: { code: string }[] }>(
    `SELECT explanation -> 'limitChecks' AS checks FROM decisions WHERE decision_id = $1`,
    [decisionId],
  );
  return rows[0]?.checks.find((check) => check.code === 'DAILY_LOSS_LIMIT');
}

describe('T139: the daily loss limit and the decision use one reading of the level', () => {
  it('never checks the LOW limit on a bet stored as HIGH', async () => {
    const playerId = await freshPlayer();
    await setPlayerLevel(db.pool, playerId, 'LOW');

    const response = await reserveAcrossLevelChange(
      reserveRequest({ playerId, stake: '10.00' }),
      'HIGH',
    );

    expect(response.riskLevel).toBe('HIGH');
    expect(response.reasonCodes).toEqual(['DAILY_LOSS_LIMIT']);
    expect(await dailyCheck(response.decisionId)).toMatchObject({ limit: '6.00' });
  });

  it('never skips the limit of a player unblocked during the reserve', async () => {
    const playerId = await freshPlayer();
    await setPlayerLevel(db.pool, playerId, 'BLOCKED');

    const response = await reserveAcrossLevelChange(
      reserveRequest({ playerId, stake: '40.00' }),
      'LOW',
    );

    expect(response.riskLevel).toBe('LOW');
    expect(response.reasonCodes).toEqual(['DAILY_LOSS_LIMIT']);
  });
});

describe('T139: a replay or a conflict does not queue on the wallet lock', () => {
  it('answers while another operation holds the wallet row', async () => {
    const playerId = await freshPlayer();
    const bet = await acceptedBet(service(), { playerId });
    const holder = await db.pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT 1 FROM wallets WHERE player_id = $1 FOR UPDATE', [playerId]);
      const answers = Promise.all([
        service().reserve(bet),
        service().reserve({ ...bet, stake: '11.00', potentialPayout: '22.00' }),
      ]);
      const winner = await Promise.race([
        answers,
        new Promise<string>((resolve) => setTimeout(resolve, 2000, 'blocked on the wallet')),
      ]);
      await holder.query('ROLLBACK');
      await answers;

      expect(winner).toMatchObject([{ kind: 'REPLAY' }, { kind: 'CONFLICT' }]);
    } finally {
      holder.release();
    }
  });

  it('replays a daily loss rejection unchanged, even after the loss is freed', async () => {
    const playerId = await freshPlayer();
    const request = reserveRequest({ playerId, stake: '30.01' });
    const first = await reserve(service(), request);
    await db.pool.query(
      `INSERT INTO player_daily_loss (player_id, day, net)
       VALUES ($1, (now() AT TIME ZONE 'UTC')::date, -100000)`,
      [playerId],
    );

    const replay = await reserve(service(), request);

    expect(first.reasonCodes).toEqual(['DAILY_LOSS_LIMIT']);
    expect(replay).toEqual({ ...first, idempotentReplay: true });
  });
});

describe('T139: operations out of order keep the daily counter right', () => {
  it('counts charge and payout once when the settle comes before the debit', async () => {
    const playerId = await freshPlayer();
    const bet = await acceptedBet(service(), { playerId });

    await operations().settle(settleRequest(bet, 'WON', '20.00'));
    await operations().debit(debitRequest(bet));

    expect((await dailyNet(playerId)).map((row) => row.net)).toEqual(['-1000']);
    await expectReconciled(db.pool, playerId);
  });

  it('counts the debit and the settle that a reserve drains from the inbox', async () => {
    const playerId = await freshPlayer();
    const bet = { reserveId: nextReserveId(), playerId };
    parked(await operations().debit(debitRequest(bet)));
    parked(await operations().settle(settleRequest(bet, 'LOST')));

    await reserve(service(), reserveRequest({ ...bet, stake: '10.00' }));

    expect((await dailyNet(playerId)).map((row) => row.net)).toEqual(['1000']);
    expect(
      (await reserve(service(), reserveRequest({ playerId, stake: '20.01' }))).reasonCodes,
    ).toEqual(['DAILY_LOSS_LIMIT']);
    await expectReconciled(db.pool, playerId);
  });
});

describe('T139: the UTC day of a charge is the day of its ledger row', () => {
  it('splits rows one millisecond before and after midnight', async () => {
    const playerId = await freshPlayer();
    await acceptedBet(service(), { playerId });
    const { rows } = await db.pool.query<{ reserve_id: string }>(
      'SELECT reserve_id FROM bets WHERE player_id = $1',
      [playerId],
    );
    // Only the counter is under test: a transaction that started before midnight writes its row
    // with that time (ledger.created_at is now()), and the counter has to file it the same way.
    for (const [kind, delta, at] of [
      ['DEBIT', -1000, '2020-01-01 23:59:59.999+00'],
      ['PAYOUT', 300, '2020-01-02 00:00:00.000+00'],
    ] as const) {
      await db.pool.query(
        `INSERT INTO ledger (player_id, reserve_id, kind, balance_delta, held_delta, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [playerId, rows[0]?.reserve_id, kind, delta, kind === 'DEBIT' ? delta : 0, at],
      );
    }

    expect(await dailyNet(playerId)).toEqual([
      { day: '2020-01-01', net: '1000' },
      { day: '2020-01-02', net: '-300' },
    ]);
  });
});

describe('T139: the migration backfills the counter from a ledger with rows', () => {
  const SINCE = readdirSync(MIGRATIONS_DIR).filter((file) => file >= '1766016009000').length;

  it('counts today only, and no refund of an earlier charge', async () => {
    const playerId = await freshPlayer();
    const lost = await acceptedBet(service(), { playerId });
    await operations().debit(debitRequest(lost));
    const won = await acceptedBet(service(), { playerId });
    await operations().debit(debitRequest(won));
    await operations().settle(settleRequest(won, 'WON', '4.00'));
    const old = await acceptedBet(service(), { playerId });
    await operations().debit(debitRequest(old));
    await db.pool.query('ALTER TABLE ledger DISABLE TRIGGER ledger_append_only');
    await db.pool.query(
      "UPDATE ledger SET created_at = created_at - interval '1 day' WHERE reserve_id = $1",
      [old.reserveId],
    );
    await db.pool.query('ALTER TABLE ledger ENABLE TRIGGER ledger_append_only');
    await operations().settle(settleRequest(old, 'VOID'));

    await migrate(db.url, 'down', SINCE);
    await migrate(db.url, 'up');

    const today = new Date().toISOString().slice(0, 10);
    expect(await dailyNet(playerId)).toEqual([{ day: today, net: '1600' }]);
  });
});
