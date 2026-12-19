import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EXPIRY_BATCH_SIZE, ExpiryJob } from '../../src/wallet/expiry.job';
import type { ReserveService } from '../../src/wallet/reserve.service';
import { createPlayer } from '../db/fixtures';
import { createTestPool, useTestDatabase } from '../db/test-database';
import { acceptedBet, elapseHold, expiryFor, type BetKey } from './operations-helpers';
import { useReconciliation } from './reconciliation-helper';
import { publishRuleSet, reserveServiceFor, selection } from './reserve-helpers';

// spec 003 CA-10 (T97, D159): one expirer at a time across replicas, a pause between its batches,
// and another replica takes over when it dies or hangs.
const db = useTestDatabase();
useReconciliation(db);
const NO_VELOCITY_VERSION = 2;
const BACKLOG = EXPIRY_BATCH_SIZE * 2 + 5;
const HOLDER_APPLICATION = 'gannar-test-expirer';
const HUNG_TIMEOUT_MS = 500;

let reserves: ReserveService;
let holderPool: Pool;
let otherPool: Pool;
let players = 0;

beforeAll(async () => {
  const holderUrl = new URL(db.url);
  holderUrl.searchParams.set('application_name', HOLDER_APPLICATION);
  holderPool = createTestPool(holderUrl.toString(), 2);
  otherPool = createTestPool(db.url, 2);
  await publishRuleSet(db.pool, NO_VELOCITY_VERSION, (rules) => ({
    ...rules,
    limits: { ...rules.limits, velocityPer10s: { base: '1000' } },
  }));
  reserves = reserveServiceFor(db.pool, NO_VELOCITY_VERSION);
});

afterAll(async () => {
  await holderPool.end();
  await otherPool.end();
});

/** `count` accepted bets of a new player, all already past their hold TTL. */
async function dueBets(count: number): Promise<BetKey[]> {
  players += 1;
  const playerId = `single-${String(players)}`;
  await createPlayer(db.pool, playerId, 1_000_000n);
  const bets: BetKey[] = [];
  for (let index = 0; index < count; index += 1) {
    bets.push(
      await acceptedBet(reserves, {
        playerId,
        selections: [selection(`SINGLE-E${String(players)}`)],
      }),
    );
  }
  for (const bet of bets) await elapseHold(db.pool, bet.reserveId);
  return bets;
}

async function stillDue(): Promise<number> {
  const { rows } = await db.pool.query<{ due: number }>(
    "SELECT count(*)::int AS due FROM bets WHERE state = 'RESERVED' AND expires_at <= now()",
  );
  return rows[0]?.due ?? 0;
}

/** A job whose first pause between batches lasts until `resume` is called. */
function pausedJob(lockIdleTimeoutMs?: number): {
  job: ExpiryJob;
  paused: Promise<'paused'>;
  resume: () => void;
} {
  let entered: (value: 'paused') => void = () => undefined;
  let resume: () => void = () => undefined;
  const paused = new Promise<'paused'>((resolve) => (entered = resolve));
  const gate = new Promise<void>((resolve) => (resume = resolve));
  const job = new ExpiryJob(expiryFor(holderPool), {
    sleep: () => {
      entered('paused');
      return gate;
    },
    ...(lockIdleTimeoutMs === undefined ? {} : { lockIdleTimeoutMs }),
  });
  return { job, paused, resume };
}

const sleep = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

describe('spec 003 CA-10: a single expirer across replicas', () => {
  it('while one replica expires, another does nothing; the backlog then drains', async () => {
    await dueBets(BACKLOG);
    const holder = pausedJob();
    const run = holder.job.runOnce();
    expect(await Promise.race([holder.paused, run.then(() => 'finished')])).toBe('paused');
    const other = await new ExpiryJob(expiryFor(otherPool)).runOnce();
    expect(other.expiredHolds).toBe(0);
    expect(await stillDue()).toBe(BACKLOG - EXPIRY_BATCH_SIZE);
    holder.resume();
    expect((await run).expiredHolds).toBe(BACKLOG);
    expect(await stillDue()).toBe(0);
  });

  it('the expirer dies mid-run: another replica takes over on its next run', async () => {
    await dueBets(BACKLOG);
    const holder = pausedJob();
    const run = holder.job.runOnce().catch(() => 'died' as const);
    expect(await Promise.race([holder.paused, run.then(() => 'finished')])).toBe('paused');
    await db.pool.query(
      'SELECT pg_terminate_backend(pid, 5000) FROM pg_stat_activity WHERE application_name = $1',
      [HOLDER_APPLICATION],
    );
    const other = await new ExpiryJob(expiryFor(otherPool)).runOnce();
    expect(other.expiredHolds).toBe(BACKLOG - EXPIRY_BATCH_SIZE);
    expect(await stillDue()).toBe(0);
    holder.resume();
    expect(await run).toBe('died');
  });

  it('the expirer hangs between batches: the database drops its session and another takes over', async () => {
    await dueBets(BACKLOG);
    const holder = pausedJob(HUNG_TIMEOUT_MS);
    const run = holder.job.runOnce().catch(() => 'died' as const);
    expect(await Promise.race([holder.paused, run.then(() => 'finished')])).toBe('paused');
    await sleep(HUNG_TIMEOUT_MS * 5);
    const other = await new ExpiryJob(expiryFor(otherPool)).runOnce();
    expect(other.expiredHolds).toBe(BACKLOG - EXPIRY_BATCH_SIZE);
    holder.resume();
    expect(await run).toBe('died');
    // T113: about 3 s alone, inherent: the test waits out the database's idle timeout for real.
  }, 30_000);

  it('a finished run frees the lock and leaves its connection without the idle timeout', async () => {
    await dueBets(1);
    const single = createTestPool(db.url, 1);
    try {
      await new ExpiryJob(expiryFor(single)).runOnce();
      const { rows } = await single.query<{ timeout: string }>(
        "SELECT current_setting('idle_session_timeout') AS timeout",
      );
      expect(rows[0]?.timeout).toBe('0');
      await dueBets(1);
      expect((await new ExpiryJob(expiryFor(otherPool)).runOnce()).expiredHolds).toBe(1);
    } finally {
      await single.end();
    }
  });
});
