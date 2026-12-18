import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OperationResult } from '../../src/wallet/operations.repository';
import type { OperationsService } from '../../src/wallet/operations.service';
import type { ReserveService } from '../../src/wallet/reserve.service';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { useReconciliation } from './reconciliation-helper';
import {
  acceptedBet,
  betRow,
  cancelRequest,
  debitRequest,
  expectReconciled,
  ledgerKinds,
  operationsServiceFor,
  settleRequest,
  type BetKey,
} from './operations-helpers';
import {
  eventLiabilityUsed,
  publishRuleSet,
  reserveRequest,
  reserveServiceFor,
  selection,
  walletState,
} from './reserve-helpers';

// conventions/03 and D103: debit, settle and cancel serialise on the wallet row and then the bet
// row, in the shared lock order, so concurrent operations on one bet or one wallet move money
// once, never deadlock, and leave the ledger reconciled.
const db = useTestDatabase();
// spec 003 CA-11: the whole database reconciles after every test of this file.
useReconciliation(db);
const NO_VELOCITY_VERSION = 2;
const CONCURRENCY = 30;
let pool: Pool;
let reserves: ReserveService;
let operations: OperationsService;

beforeAll(async () => {
  pool = new Pool({ connectionString: db.url, max: CONCURRENCY });
  await publishRuleSet(db.pool, NO_VELOCITY_VERSION, (rules) => ({
    ...rules,
    limits: { ...rules.limits, velocityPer10s: { base: '1000' } },
  }));
  reserves = reserveServiceFor(pool, NO_VELOCITY_VERSION);
  operations = operationsServiceFor(pool);
});

afterAll(async () => {
  await pool.end();
});

async function settleAll(work: readonly Promise<OperationResult>[]): Promise<OperationResult[]> {
  const results = await Promise.allSettled(work);
  expect(results.filter((result) => result.status === 'rejected')).toEqual([]);
  return results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
}

/** Balance a 10.00 @ 2.00 bet of a 100.00 wallet must end with, by its final state. */
function expectedBalance(state: string | undefined): bigint {
  if (state === 'SETTLED') return 11_000n;
  if (state === 'CANCELLED') return 10_000n;
  throw new Error(`unexpected final state ${String(state)}`);
}

describe('concurrent operations on one bet', () => {
  it('debit, settle WON and cancel at the same instant: one outcome, money moved once', async () => {
    const bets: BetKey[] = [];
    for (let index = 0; index < CONCURRENCY / 3; index += 1) {
      await createPlayer(db.pool, `cc-${String(index)}`, 10_000n);
      bets.push(await acceptedBet(reserves, { playerId: `cc-${String(index)}` }));
    }
    await settleAll(
      bets.flatMap((bet) => [
        operations.debit(debitRequest(bet)),
        operations.settle(settleRequest(bet, 'WON', '20.00')),
        operations.cancel(cancelRequest(bet)),
      ]),
    );
    for (const bet of bets) {
      const kinds = await ledgerKinds(db.pool, bet.reserveId);
      expect(new Set(kinds).size, kinds.join(',')).toBe(kinds.length);
      const state = (await betRow(db.pool, bet.reserveId))?.state;
      expect((await walletState(db.pool, bet.playerId)).balance).toBe(expectedBalance(state));
      await expectReconciled(db.pool, bet.playerId);
    }
  });

  it('the same settle sent concurrently pays once; the others are replays', async () => {
    await createPlayer(db.pool, 'cc-dup', 10_000n);
    const bet = await acceptedBet(reserves, { playerId: 'cc-dup' });
    const results = await settleAll(
      Array.from({ length: CONCURRENCY }, () =>
        operations.settle(settleRequest(bet, 'WON', '20.00')),
      ),
    );
    expect(results.filter((result) => result.kind === 'APPLIED')).toHaveLength(1);
    expect(results.filter((result) => result.kind === 'REPLAY')).toHaveLength(CONCURRENCY - 1);
    expect(await ledgerKinds(db.pool, bet.reserveId)).toEqual(['HOLD', 'DEBIT', 'PAYOUT']);
    expect((await walletState(db.pool, 'cc-dup')).balance).toBe(11_000n);
    await expectReconciled(db.pool, 'cc-dup');
  });
});

describe('concurrent operations across bets of one wallet', () => {
  it('debits and settles of many bets of one player add up exactly', async () => {
    await createPlayer(db.pool, 'cc-wallet', 100_000n);
    const bets: BetKey[] = [];
    for (let index = 0; index < CONCURRENCY; index += 1) {
      bets.push(await acceptedBet(reserves, { playerId: 'cc-wallet' }));
    }
    const won = bets.filter((_, index) => index % 2 === 0);
    const lost = bets.filter((_, index) => index % 2 === 1);
    await settleAll([
      ...bets.map((bet) => operations.debit(debitRequest(bet))),
      ...won.map((bet) => operations.settle(settleRequest(bet, 'WON', '20.00'))),
      ...lost.map((bet) => operations.settle(settleRequest(bet, 'LOST'))),
    ]);
    // 30 stakes of 10.00 charged once each, 15 payouts of 20.00.
    expect(await walletState(db.pool, 'cc-wallet')).toEqual({
      balance: 100_000n - 30_000n + 30_000n,
      held: 0n,
      exposure: 0n,
    });
    await expectReconciled(db.pool, 'cc-wallet');
  });
});

describe('multi-event bets: closing and opening liability concurrently', () => {
  it('settles, cancels and reserves on the same events never deadlock and add up', async () => {
    const events = ['MX-A', 'MX-B', 'MX-C'];
    const open: BetKey[] = [];
    for (let index = 0; index < CONCURRENCY / 2; index += 1) {
      const playerId = `mx-${String(index)}`;
      await createPlayer(db.pool, playerId, 100_000n);
      const picks = index % 2 === 0 ? events : [...events].reverse();
      open.push(
        await acceptedBet(reserves, {
          playerId,
          selections: picks.map((eventId) => selection(eventId, '1.50')),
        }),
      );
    }
    const newcomers = open.map((bet, index) =>
      reserveRequest({
        playerId: bet.playerId,
        selections: (index % 2 === 0 ? [...events].reverse() : events).map((eventId) =>
          selection(eventId, '1.50'),
        ),
      }),
    );
    const results = await Promise.allSettled([
      ...open.map((bet, index) =>
        index % 2 === 0
          ? operations.settle(settleRequest(bet, 'LOST'))
          : operations.cancel(cancelRequest(bet)),
      ),
      ...newcomers.map((request) => reserves.reserve(request)),
    ]);
    expect(results.filter((result) => result.status === 'rejected')).toEqual([]);
    const { rows } = await db.pool.query<{ open: string }>(
      `SELECT coalesce(sum(net_liability), 0)::text AS open FROM bets
       WHERE state IN ('RESERVED', 'DEBITED') AND player_id LIKE 'mx-%'`,
    );
    for (const eventId of events) {
      expect(await eventLiabilityUsed(db.pool, eventId)).toBe(BigInt(rows[0]?.open ?? '-1'));
    }
    for (const bet of open) await expectReconciled(db.pool, bet.playerId);
  });
});
