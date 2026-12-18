import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ExpiryJob } from '../../src/wallet/expiry.job';
import type { OperationsService } from '../../src/wallet/operations.service';
import type { ReserveService } from '../../src/wallet/reserve.service';
import { createPlayer, HASH_A } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { useReconciliation } from './reconciliation-helper';
import {
  acceptedBet,
  answered,
  betRow,
  debitRequest,
  elapseHold,
  expectReconciled,
  expiryFor,
  ledgerKinds,
  operationsServiceFor,
  type BetKey,
} from './operations-helpers';
import {
  eventLiabilityUsed,
  publishRuleSet,
  reserveServiceFor,
  selection,
  walletState,
} from './reserve-helpers';

// spec 003 CA-10: expiry releases the hold once, safe with concurrent jobs (FOR UPDATE SKIP LOCKED).
const db = useTestDatabase();
// spec 003 CA-11: the whole database reconciles after every test of this file.
useReconciliation(db);
/** Rule set 2: v1 without the velocity cap, so one player can hold many bets at once. */
const NO_VELOCITY_VERSION = 2;
const JOBS = 8;
const PLAYERS = 6;
const BETS_PER_PLAYER = 10;
let pool: Pool;
let reserves: ReserveService;
let operations: OperationsService;

beforeAll(async () => {
  pool = new Pool({ connectionString: db.url, max: JOBS + PLAYERS * 2 });
  await publishRuleSet(db.pool, NO_VELOCITY_VERSION, (rules) => ({
    ...rules,
    limits: { ...rules.limits, velocityPer10s: { base: '1000' } },
  }));
  reserves = reserveServiceFor(db.pool, NO_VELOCITY_VERSION);
  operations = operationsServiceFor(pool);
});

afterAll(async () => {
  await pool.end();
});

/** `count` accepted bets of 10.00 for a new player with 1,000.00, all on `eventId`. */
async function betsOf(playerId: string, count: number, eventId: string): Promise<BetKey[]> {
  await createPlayer(db.pool, playerId, 100_000n);
  const bets: BetKey[] = [];
  for (let index = 0; index < count; index += 1) {
    bets.push(await acceptedBet(reserves, { playerId, selections: [selection(eventId)] }));
  }
  return bets;
}

async function releaseCount(reserveId: string): Promise<number> {
  return (await ledgerKinds(db.pool, reserveId)).filter((kind) => kind === 'RELEASE').length;
}

describe('spec 003 CA-10: expiry job', () => {
  it('releases an expired hold once: RELEASE row, held, exposure and event liability back', async () => {
    const [bet] = await betsOf('ex-1', 1, 'EX-E1');
    if (!bet) throw new Error('no bet');
    await elapseHold(db.pool, bet.reserveId);
    expect(await expiryFor(db.pool).expireHolds(100)).toBe(1);
    expect(await expiryFor(db.pool).expireHolds(100)).toBe(0);
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'RELEASE']);
    expect(await betRow(db.pool, bet.reserveId)).toMatchObject({ state: 'EXPIRED' });
    expect(await walletState(db.pool, 'ex-1')).toEqual({
      balance: 100_000n,
      held: 0n,
      exposure: 0n,
    });
    expect(await eventLiabilityUsed(db.pool, 'EX-E1')).toBe(0n);
    await expectReconciled(db.pool, 'ex-1');
  });

  it('leaves holds within their TTL and bets already debited untouched', async () => {
    const [fresh, debited] = await betsOf('ex-2', 2, 'EX-E2');
    if (!fresh || !debited) throw new Error('no bets');
    answered(await operations.debit(debitRequest(debited)));
    await elapseHold(db.pool, debited.reserveId);
    expect(await expiryFor(db.pool).expireHolds(100)).toBe(0);
    expect(await betRow(db.pool, fresh.reserveId)).toMatchObject({ state: 'RESERVED' });
    expect(await betRow(db.pool, debited.reserveId)).toMatchObject({ state: 'DEBITED' });
    await expectReconciled(db.pool, 'ex-2');
  });

  it('the Nest job runs one pass through the same SQL', async () => {
    const [bet] = await betsOf('ex-3', 1, 'EX-E3');
    if (!bet) throw new Error('no bet');
    await elapseHold(db.pool, bet.reserveId);
    const run = await new ExpiryJob(expiryFor(db.pool)).runOnce();
    expect(run.expiredHolds).toBeGreaterThanOrEqual(1);
    expect(await betRow(db.pool, bet.reserveId)).toMatchObject({ state: 'EXPIRED' });
  });
});

describe('spec 003 CA-10: concurrent expiry jobs', () => {
  it(`${String(JOBS)} jobs at once release every hold exactly once`, async () => {
    const bets: BetKey[] = [];
    for (let index = 0; index < PLAYERS; index += 1) {
      bets.push(
        ...(await betsOf(`exc-${String(index)}`, BETS_PER_PLAYER, `EXC-E${String(index % 2)}`)),
      );
    }
    await db.pool.query(
      "UPDATE bets SET expires_at = now() - interval '1 second' WHERE player_id LIKE 'exc-%'",
    );
    const expiry = expiryFor(pool);
    const runs = await Promise.allSettled(
      Array.from({ length: JOBS }, () => expiry.expireHolds(7)),
    );
    const failures = runs.filter((run) => run.status === 'rejected');
    expect(failures).toEqual([]);
    let expired = runs.reduce((sum, run) => sum + (run.status === 'fulfilled' ? run.value : 0), 0);
    expired += await expiry.expireHolds(1_000);
    expect(expired).toBe(bets.length);
    for (const bet of bets) expect(await releaseCount(bet.reserveId)).toBe(1);
    for (let index = 0; index < PLAYERS; index += 1) {
      expect(await walletState(db.pool, `exc-${String(index)}`)).toMatchObject({
        held: 0n,
        exposure: 0n,
      });
      await expectReconciled(db.pool, `exc-${String(index)}`);
    }
    expect(await eventLiabilityUsed(db.pool, 'EXC-E0')).toBe(0n);
    expect(await eventLiabilityUsed(db.pool, 'EXC-E1')).toBe(0n);
  });

  it('jobs racing with debits of the same wallets: no deadlock, no lost or double release', async () => {
    // One wallet holds both the due bets and the bets being debited, so jobs and debits contend.
    const bets = await betsOf('exr-1', BETS_PER_PLAYER * 2, 'EXR-E');
    const due = bets.slice(0, BETS_PER_PLAYER);
    const live = bets.slice(BETS_PER_PLAYER);
    for (const bet of due) await elapseHold(db.pool, bet.reserveId);
    const expiry = expiryFor(pool);
    const work = [
      ...Array.from({ length: JOBS }, () => expiry.expireHolds(3)),
      ...live.map((bet) => operations.debit(debitRequest(bet))),
    ];
    const results = await Promise.allSettled(work);
    expect(results.filter((result) => result.status === 'rejected')).toEqual([]);
    await expiry.expireHolds(1_000);
    for (const bet of due) expect(await releaseCount(bet.reserveId)).toBe(1);
    for (const bet of live) {
      expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'DEBIT']);
    }
    await expectReconciled(db.pool, 'exr-1');
  });
});

describe('spec 003: parked events older than 24 h move to dead letters', () => {
  it('INBOX_EXPIRED for stale events; fresh ones stay parked', async () => {
    const park = `INSERT INTO inbox_events (operation, reserve_id, payload, payload_hash, received_at)
                  VALUES ('SETTLE', $1, '{}', $2, now() - $3::interval)`;
    await db.pool.query(park, ['EXI-old', HASH_A, '25 hours']);
    await db.pool.query(park, ['EXI-new', HASH_A, '1 hour']);
    expect(await expiryFor(db.pool).expireInbox(24 * 60 * 60, 100)).toBe(1);
    const { rows } = await db.pool.query<{ reserve_id: string; reason: string }>(
      "SELECT reserve_id, reason FROM dead_letters WHERE reserve_id LIKE 'EXI-%'",
    );
    expect(rows).toEqual([{ reserve_id: 'EXI-old', reason: 'INBOX_EXPIRED' }]);
    const { rows: pending } = await db.pool.query<{ reserve_id: string }>(
      "SELECT reserve_id FROM inbox_events WHERE reserve_id LIKE 'EXI-%'",
    );
    expect(pending).toEqual([{ reserve_id: 'EXI-new' }]);
  });
});
