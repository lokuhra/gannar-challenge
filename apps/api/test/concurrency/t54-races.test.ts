import type { ReserveRequest } from 'contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { ReserveService } from '../../src/wallet/reserve.service';
import type { ReserveCommand } from '../../src/wallet/reserve.repository';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import {
  betRow,
  cancelRequest,
  expectReconciled,
  ledgerKinds,
  operationsServiceFor,
  parked,
  settleRequest,
} from '../wallet/operations-helpers';
import { useReconciliation } from '../wallet/reconciliation-helper';
import {
  eventLiabilityUsed,
  fixedRuleSet,
  nextReserveId,
  reserve,
  reserveRequest,
  reserveServiceFor,
  selection,
  walletState,
} from '../wallet/reserve-helpers';
import { postWallet, startApi } from '../idempotency/http-app';

// T54: the race cases that decide whether money can be lost or duplicated. Each one holds one side
// open (an uncommitted transaction) so the order is not left to luck.
const db = useTestDatabase();
useReconciliation(db);
let operations: ReturnType<typeof operationsServiceFor>;
let reserves: ReturnType<typeof reserveServiceFor>;
let sequence = 0;

beforeAll(async () => {
  operations = operationsServiceFor(db.pool);
  reserves = reserveServiceFor(db.pool);
  for (let index = 1; index <= 8; index += 1)
    await createPlayer(db.pool, `t54-${String(index)}`, 10_000n);
});

const nextPlayer = (): string => {
  sequence += 1;
  return `t54-${String(sequence)}`;
};

/** The command `wallet_reserve` receives for a request, captured without running it. */
async function commandOf(request: ReserveRequest): Promise<ReserveCommand> {
  let captured: ReserveCommand | undefined;
  const capture = new ReserveService(
    {
      reserve: (command: ReserveCommand) => {
        captured = command;
        return Promise.resolve({ kind: 'CONFLICT' as const });
      },
    } as never,
    fixedRuleSet(db.pool, 1),
  );
  await capture.reserve(request);
  if (!captured) throw new Error('no command');
  return captured;
}

const pending = <T>(work: Promise<T>): { isDone: () => boolean; result: Promise<T> } => {
  let done = false;
  return { isDone: () => done, result: work.finally(() => (done = true)) };
};
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('(1) a cancel that arrives before its reserve', () => {
  it('rejects the late reserve, holds nothing and charges no event liability', async () => {
    const bet = { reserveId: nextReserveId('T54C'), playerId: nextPlayer() };
    parked(await operations.cancel(cancelRequest(bet)));
    const response = await reserve(
      reserves,
      reserveRequest({ ...bet, selections: [selection('E-T54-1')] }),
    );
    expect(response.reasonCodes).toEqual(['ALREADY_CANCELLED']);
    expect(await walletState(db.pool, bet.playerId)).toEqual({
      balance: 10_000n,
      held: 0n,
      exposure: 0n,
    });
    expect(await eventLiabilityUsed(db.pool, 'E-T54-1')).toBe(0n);
    expect(await betRow(db.pool, bet.reserveId)).toBeUndefined();
  });

  it('a cancel that arrives while the reserve is uncommitted waits and then releases the hold', async () => {
    const request = reserveRequest({ playerId: nextPlayer(), selections: [selection('E-T54-2')] });
    const command = await commandOf(request);
    const client = await db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT wallet_reserve($1::jsonb)', [JSON.stringify(command)]);
      const racing = pending(operations.cancel(cancelRequest(request)));
      await pause(300);
      await client.query('COMMIT');
      await racing.result;
    } finally {
      await client.query('ROLLBACK').catch(() => undefined);
      client.release();
    }
    expect(await betRow(db.pool, request.reserveId)).toMatchObject({ state: 'CANCELLED' });
    expect(await walletState(db.pool, request.playerId)).toEqual({
      balance: 10_000n,
      held: 0n,
      exposure: 0n,
    });
    expect(await eventLiabilityUsed(db.pool, 'E-T54-2')).toBe(0n);
    await expectReconciled(db.pool, request.playerId);
  });
});

describe('(2) a settle that arrives while the reserve transaction has not committed', () => {
  it('is never lost: the bet ends settled exactly once, paid once', async () => {
    const request = reserveRequest({ playerId: nextPlayer(), selections: [selection('E-T54-3')] });
    const command = await commandOf(request);
    const client = await db.pool.connect();
    let settle: ReturnType<typeof pending<unknown>>;
    try {
      await client.query('BEGIN');
      await client.query('SELECT wallet_reserve($1::jsonb)', [JSON.stringify(command)]);
      settle = pending(operations.settle(settleRequest(request, 'WON', '20.00')));
      await pause(300);
      await client.query('COMMIT');
      await settle.result;
    } finally {
      await client.query('ROLLBACK').catch(() => undefined);
      client.release();
    }
    expect(await betRow(db.pool, request.reserveId)).toMatchObject({ state: 'SETTLED' });
    expect(await ledgerKinds(db.pool, request.reserveId)).toEqual(['HOLD', 'DEBIT', 'PAYOUT']);
    expect(await walletState(db.pool, request.playerId)).toEqual({
      balance: 11_000n,
      held: 0n,
      exposure: 0n,
    });
    const again = await operations.settle(settleRequest(request, 'WON', '20.00'));
    expect(again).toMatchObject({ kind: 'REPLAY' });
    expect(await ledgerKinds(db.pool, request.reserveId)).toEqual(['HOLD', 'DEBIT', 'PAYOUT']);
    await expectReconciled(db.pool, request.playerId);
  });
});

describe('(3) a reserve key reused with any other field changed', () => {
  it('is IDEMPOTENCY_CONFLICT for the payout, the odds, the currency, the live flag and the event', async () => {
    const app = await startApi(db.url);
    try {
      const original = reserveRequest({
        playerId: nextPlayer(),
        selections: [selection('E-T54-4')],
      });
      expect((await postWallet(app, 'reserve', original)).body).toMatchObject({
        decision: 'ACCEPTED',
      });
      const changed: Record<string, ReserveRequest> = {
        payout: { ...original, potentialPayout: '20.01' },
        odds: { ...original, selections: [selection('E-T54-4', '2.01')], potentialPayout: '20.10' },
        currency: { ...original, currency: 'EUR' },
        live: { ...original, selections: [selection('E-T54-4', '2.00', { isLive: true })] },
        event: { ...original, selections: [selection('E-T54-5')] },
        market: { ...original, selections: [selection('E-T54-4', '2.00', { market: 'Other' })] },
      };
      for (const [field, request] of Object.entries(changed)) {
        const answer = await postWallet(app, 'reserve', request);
        expect(answer.status, field).toBe(409);
        expect(answer.body, field).toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
      }
      expect(await walletState(db.pool, original.playerId)).toEqual({
        balance: 10_000n,
        held: 1_000n,
        exposure: 1_000n,
      });
    } finally {
      await app.close();
    }
  });
});
