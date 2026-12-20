import type { ReserveResponse } from 'contracts';
import type { Pool, PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OperationResult } from '../../src/wallet/operations.repository';
import type { OperationsService } from '../../src/wallet/operations.service';
import { createPlayer } from '../db/fixtures';
import { createTestPool, useTestDatabase } from '../db/test-database';
import { useReconciliation } from '../wallet/reconciliation-helper';
import {
  betRow,
  cancelRequest,
  debitRequest,
  expectReconciled,
  expectRejected,
  operationsServiceFor,
  parked,
  settleRequest,
  type BetKey,
} from '../wallet/operations-helpers';
import {
  nextReserveId,
  reserve,
  reserveRequest,
  reserveServiceFor,
  walletState,
} from '../wallet/reserve-helpers';

// spec 003 CA-7c (D169): a debit, settle or cancel that arrives while its reserve is being decided,
// with a playerId that is not the reserve's (another player, or one with no wallet), shares no
// wallet lock with it. It must still be serialised with the reserve: one of them sees the other.
// The interleaving is forced by holding the first transaction open.
const db = useTestDatabase();
useReconciliation(db);
let pool: Pool;
let sequence = 0;

beforeAll(() => {
  pool = createTestPool(db.url, 8);
});

afterAll(async () => {
  await pool.end();
});

type Operation = 'debit' | 'settle' | 'cancel';
const OPERATIONS: readonly Operation[] = ['debit', 'settle', 'cancel'];
const STRANGERS = ['another player', 'an unknown player'] as const;
type Stranger = (typeof STRANGERS)[number];

async function scenario(stranger: Stranger): Promise<{ owner: BetKey; other: BetKey }> {
  sequence += 1;
  const reserveId = nextReserveId();
  const owner = { reserveId, playerId: `p-early-owner-${String(sequence)}` };
  const other = { reserveId, playerId: `p-early-other-${String(sequence)}` };
  await createPlayer(db.pool, owner.playerId, 10_000n);
  if (stranger === 'another player') await createPlayer(db.pool, other.playerId, 10_000n);
  return { owner, other };
}

function send(
  service: OperationsService,
  operation: Operation,
  bet: BetKey,
): Promise<OperationResult> {
  if (operation === 'debit') return service.debit(debitRequest(bet));
  if (operation === 'settle') return service.settle(settleRequest(bet, 'WON', '20.00'));
  return service.cancel(cancelRequest(bet));
}

function decide(on: Pool, owner: BetKey): Promise<ReserveResponse> {
  return reserve(reserveServiceFor(on), reserveRequest(owner));
}

/**
 * Runs `first` inside a transaction that stays open while `second` runs on another connection.
 * The transaction commits once `second` has answered or is waiting on a lock, whichever comes
 * first, so the outcome does not depend on timing.
 */
async function overlap<A, B>(
  first: (inTransaction: Pool) => Promise<A>,
  second: () => Promise<B>,
): Promise<{ first: A; second: B }> {
  const client: PoolClient = await pool.connect();
  try {
    await client.query('BEGIN');
    const firstResult = await first(client as unknown as Pool);
    const progress = { isDone: false };
    const pending = second().finally(() => {
      progress.isDone = true;
    });
    pending.catch(() => undefined);
    while (!progress.isDone && !(await isSomeoneWaiting())) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    await client.query('COMMIT');
    return { first: firstResult, second: await pending };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function isSomeoneWaiting(): Promise<boolean> {
  const { rows } = await db.pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM pg_stat_activity
     WHERE datname = current_database() AND wait_event_type = 'Lock'`,
  );
  return (rows[0]?.n ?? 0) > 0;
}

async function leftovers(reserveId: string): Promise<unknown> {
  const { rows } = await db.pool.query(
    `SELECT (SELECT count(*)::int FROM inbox_events
             WHERE reserve_id = $1 AND applied_at IS NULL) AS "pendingEvents",
            (SELECT count(*)::int FROM tombstones WHERE reserve_id = $1) AS tombstones,
            (SELECT coalesce(array_agg(reason::text), '{}') FROM dead_letters
             WHERE reserve_id = $1 AND reason <> 'REFUSED_RESULT') AS "deadLetters"`,
    [reserveId],
  );
  return rows[0];
}

/** The owner's bet is held and nothing of the stranger touched it or anyone's money. */
async function expectUntouchedHold(owner: BetKey): Promise<void> {
  await expect(betRow(db.pool, owner.reserveId)).resolves.toMatchObject({
    state: 'RESERVED',
    isDebited: false,
  });
  await expect(walletState(db.pool, owner.playerId)).resolves.toMatchObject({
    balance: 10_000n,
    held: 1_000n,
  });
  await expectReconciled(db.pool, owner.playerId);
}

describe.each(STRANGERS)('CA-7c: an operation of %s overlapping the reserve', (stranger) => {
  it.each(OPERATIONS)(
    '%s arriving while the reserve is deciding is refused, never left behind',
    async (operation) => {
      const { owner, other } = await scenario(stranger);

      const outcome = await overlap(
        (held) => decide(held, owner),
        () => send(operationsServiceFor(pool), operation, other),
      );

      expect(outcome.first.decision).toBe('ACCEPTED');
      expectRejected(outcome.second, 409, 'INVALID_STATE');
      await expect(leftovers(owner.reserveId)).resolves.toEqual({
        pendingEvents: 0,
        tombstones: 0,
        deadLetters: [],
      });
      await expectUntouchedHold(owner);
    },
  );

  it.each(['debit', 'settle'] as const)(
    '%s still being parked when the reserve arrives is drained and dead-lettered',
    async (operation) => {
      const { owner, other } = await scenario(stranger);

      const outcome = await overlap(
        (held) => send(operationsServiceFor(held), operation, other),
        () => decide(pool, owner),
      );

      parked(outcome.first);
      expect(outcome.second.decision).toBe('ACCEPTED');
      await expect(leftovers(owner.reserveId)).resolves.toEqual({
        pendingEvents: 0,
        tombstones: 0,
        deadLetters: ['INVALID_EVENT'],
      });
      await expectUntouchedHold(owner);
    },
  );

  it('cancel still writing its tombstone when the reserve arrives rejects the reserve', async () => {
    const { owner, other } = await scenario(stranger);

    const outcome = await overlap(
      (held) => send(operationsServiceFor(held), 'cancel', other),
      () => decide(pool, owner),
    );

    parked(outcome.first);
    expect(outcome.second.decision).toBe('REJECTED');
    expect(outcome.second.reasonCodes).toContain('ALREADY_CANCELLED');
    await expect(walletState(db.pool, owner.playerId)).resolves.toMatchObject({
      balance: 10_000n,
      held: 0n,
    });
  });
});
