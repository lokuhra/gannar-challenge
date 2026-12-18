import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ExpiryJob } from '../../src/wallet/expiry.job';
import type { OperationsService } from '../../src/wallet/operations.service';
import type { ReserveService } from '../../src/wallet/reserve.service';
import { createPlayer, HASH_A } from '../db/fixtures';
import { useTestDatabase, createTestPool } from '../db/test-database';
import { useReconciliation } from './reconciliation-helper';
import {
  acceptedBet,
  answered,
  betRow,
  cancelRequest,
  debitRequest,
  elapseHold,
  expectReconciled,
  expiryFor,
  ledgerKinds,
  operationsServiceFor,
  settleRequest,
  type BetKey,
} from './operations-helpers';
import type { OperationResult } from '../../src/wallet/operations.repository';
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
  pool = createTestPool(db.url, JOBS + PLAYERS * 2);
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

const sleep = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

/** The closing operation of the race: settle WON 20.00 for even bets, cancel for odd ones. */
function closeBet(bet: BetKey, index: number): ReturnType<OperationsService['settle']> {
  return index % 2 === 0
    ? operations.settle(settleRequest(bet, 'WON', '20.00'))
    : operations.cancel(cancelRequest(bet));
}

/**
 * Exactly one closing outcome per bet, consistent with the answer the provider got: an applied
 * settle (charged and paid once) or cancel (released once), or a 409 RESERVE_EXPIRED and one
 * expiry release. Never a settle or cancel plus an expiry.
 */
async function expectOneClose(bet: BetKey, index: number, result: OperationResult): Promise<void> {
  const kinds = await ledgerKinds(db.pool, bet.reserveId);
  const state = (await betRow(db.pool, bet.reserveId))?.state;
  if (result.kind === 'REJECTED') {
    expect(result, bet.reserveId).toMatchObject({ status: 409, code: 'RESERVE_EXPIRED' });
    expect({ state, kinds }, bet.reserveId).toEqual({
      state: 'EXPIRED',
      kinds: ['HOLD', 'RELEASE'],
    });
    return;
  }
  expect(result, bet.reserveId).toMatchObject({ kind: 'APPLIED', status: 200 });
  expect({ state, kinds }, bet.reserveId).toEqual(
    index % 2 === 0
      ? { state: 'SETTLED', kinds: ['HOLD', 'DEBIT', 'PAYOUT'] }
      : { state: 'CANCELLED', kinds: ['HOLD', 'RELEASE'] },
  );
}

/** Hold deadlines spread over the race window: 20 ms to 20 + 9 x 15 ms from now (database clock). */
async function spreadDeadlines(bets: readonly BetKey[]): Promise<void> {
  for (const [index, bet] of bets.entries()) {
    await db.pool.query(
      'UPDATE bets SET expires_at = now() + make_interval(secs => $2) WHERE reserve_id = $1',
      [bet.reserveId, (20 + (index % 10) * 15) / 1_000],
    );
  }
}

/** One expiry job instance running small batches until `stopAt` (epoch ms). */
async function expireInLoop(stopAt: number): Promise<number> {
  const expiry = expiryFor(pool);
  let expired = 0;
  while (Date.now() < stopAt) expired += await expiry.expireHolds(3);
  return expired;
}

// T40a item 5: expiry raced against settle and cancel. The hold deadlines fall inside the race
// window, so some operations start before the deadline and some after, while jobs run in a loop.
describe('spec 003 CA-10: expiry racing with settle and cancel', () => {
  const RACE_PLAYERS = 3;
  const RACE_WINDOW_MS = 200;

  it('holds already past their TTL: settle and cancel are 409 RESERVE_EXPIRED, one release', async () => {
    const bets = await betsOf('exs-0', 6, 'EXS-E0');
    for (const bet of bets) await elapseHold(db.pool, bet.reserveId);
    const expiry = expiryFor(pool);
    const results = await Promise.all([
      ...Array.from({ length: JOBS }, () => expiry.expireHolds(2)),
      ...bets.map((bet, index) => closeBet(bet, index)),
    ]);
    await expiry.expireHolds(1_000);
    const answers = results.slice(JOBS) as OperationResult[];
    for (const [index, bet] of bets.entries()) {
      const answer = answers[index];
      if (!answer) throw new Error('missing answer');
      expect(answer.kind).toBe('REJECTED');
      await expectOneClose(bet, index, answer);
    }
    await expectReconciled(db.pool, 'exs-0');
  });

  it('deadlines inside the race window: every bet is closed exactly once', async () => {
    const bets: BetKey[] = [];
    for (let player = 1; player <= RACE_PLAYERS; player += 1) {
      bets.push(...(await betsOf(`exs-${String(player)}`, BETS_PER_PLAYER, 'EXS-E1')));
    }
    await spreadDeadlines(bets);
    const operationsRun = Promise.all(
      bets.map(async (bet, index) => {
        await sleep((index * 7) % (RACE_WINDOW_MS - 20));
        return closeBet(bet, index);
      }),
    );
    const jobs = await Promise.allSettled(
      Array.from({ length: JOBS }, () => expireInLoop(Date.now() + RACE_WINDOW_MS)),
    );
    const answers = await operationsRun;
    expect(jobs.filter((job) => job.status === 'rejected')).toEqual([]);
    await expiryFor(pool).expireHolds(1_000);
    for (const [index, bet] of bets.entries()) {
      const answer = answers[index];
      if (!answer) throw new Error('missing answer');
      await expectOneClose(bet, index, answer);
    }
    const closings = answers.map((answer) => answer.kind);
    // The window is wide enough that both sides of the race happen (not a vacuous pass).
    expect(closings).toContain('APPLIED');
    expect(closings).toContain('REJECTED');
    for (let player = 1; player <= RACE_PLAYERS; player += 1) {
      await expectReconciled(db.pool, `exs-${String(player)}`);
    }
    // Every bet is closed, whichever way: nothing is left on the event.
    expect(await eventLiabilityUsed(db.pool, 'EXS-E1')).toBe(0n);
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
