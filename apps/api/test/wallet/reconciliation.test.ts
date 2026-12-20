import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ReconciliationSchema } from 'contracts';
import type { PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ReconciliationService,
  type Queryable,
  type ReconciliationReport,
} from '../../src/reconciliation/reconciliation.service';
import type { OperationsService } from '../../src/wallet/operations.service';
import type { ReserveService } from '../../src/wallet/reserve.service';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { startApi } from '../idempotency/http-app';
import { call, DEMO_VIEWER, login } from '../backoffice/backoffice-helpers';
import {
  acceptedBet,
  answered,
  cancelRequest,
  debitRequest,
  elapseHold,
  expiryFor,
  operationsServiceFor,
  settleRequest,
  type BetKey,
} from './operations-helpers';
import { assertReconciled } from './reconciliation-helper';
import {
  reserve,
  reserveRequest,
  reserveServiceFor,
  selection,
  walletState,
} from './reserve-helpers';

// spec 003 CA-11: reconciliation `balance = opening + sum(balance_delta)`, `held = sum(held_delta)`,
// no negatives, exposure within the caps; and it catches deliberately corrupted data.
const db = useTestDatabase();
let reserves: ReserveService;
let operations: OperationsService;

/** Rule set v1 caps in cents (spec 002): player exposure 100,000.00, event liability 2,000,000.00. */
const PLAYER_EXPOSURE_CAP = 10_000_000n;
const EVENT_LIABILITY_CAP = 200_000_000n;

/** Players of the clean scenario: every bet state of spec 003, plus a rejected reserve. */
const PLAYERS = [
  'rc-open',
  'rc-debited',
  'rc-won',
  'rc-lost',
  'rc-void',
  'rc-cancel',
  'rc-expired',
];
const OPEN_BET: { current?: BetKey } = {};

beforeAll(async () => {
  reserves = reserveServiceFor(db.pool);
  operations = operationsServiceFor(db.pool);
  for (const playerId of PLAYERS) await createPlayer(db.pool, playerId, 10_000n);

  // Open (RESERVED) bet on two events.
  OPEN_BET.current = await acceptedBet(reserves, {
    playerId: 'rc-open',
    selections: [selection('RC-E1'), selection('RC-E2', '1.50')],
  });
  // DEBITED, still open.
  answered(
    await operations.debit(
      debitRequest(
        await acceptedBet(reserves, { playerId: 'rc-debited', selections: [selection('RC-E1')] }),
      ),
    ),
  );
  // Debit then settle WON.
  const won = await acceptedBet(reserves, { playerId: 'rc-won', selections: [selection('RC-E1')] });
  answered(await operations.debit(debitRequest(won)));
  answered(await operations.settle(settleRequest(won, 'WON', '20.00')));
  // Settle LOST before debit (implicit debit).
  const lost = await acceptedBet(reserves, {
    playerId: 'rc-lost',
    selections: [selection('RC-E2')],
  });
  answered(await operations.settle(settleRequest(lost, 'LOST')));
  // Debit then VOID (refund).
  const voided = await acceptedBet(reserves, { playerId: 'rc-void' });
  answered(await operations.debit(debitRequest(voided)));
  answered(await operations.settle(settleRequest(voided, 'VOID')));
  // Cancel before debit (release).
  answered(
    await operations.cancel(cancelRequest(await acceptedBet(reserves, { playerId: 'rc-cancel' }))),
  );
  // Expired hold.
  const expired = await acceptedBet(reserves, { playerId: 'rc-expired' });
  await elapseHold(db.pool, expired.reserveId);
  await expiryFor(db.pool).expireHolds(100);
  // Rejected reserve: decision row only.
  const rejected = await reserve(
    reserves,
    reserveRequest({ playerId: 'rc-cancel', stake: '1000.00' }),
  );
  expect(rejected.decision).toBe('REJECTED');
}, 60_000);

function reconcile(database: Queryable = db.pool): Promise<ReconciliationReport> {
  return new ReconciliationService(database).reconcile();
}

describe('spec 003 CA-11: reconciliation of consistent data', () => {
  it('reports OK with every wallet checked after every bet state of spec 003', async () => {
    const report = await reconcile();

    expect(report.violations).toEqual([]);
    expect(report).toMatchObject({
      status: 'OK',
      walletsChecked: PLAYERS.length,
      mismatches: 0,
      negativeBalances: 0,
      exposureBreaches: 0,
    });
    expect(Number.isNaN(Date.parse(report.checkedAt))).toBe(false);
  });

  it('assertReconciled passes on consistent data', async () => {
    await expect(assertReconciled(db.pool)).resolves.toMatchObject({ status: 'OK' });
  });
});

/**
 * Corrupts the data inside a transaction, reconciles on that same connection, then rolls back, so
 * every case sees exactly one corruption and the database stays consistent for the next one.
 */
async function reconcileCorrupted(
  corrupt: (client: PoolClient) => Promise<void>,
): Promise<ReconciliationReport> {
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    await corrupt(client);
    return await reconcile(client);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

/** Wallet `playerId` as decimal strings of cents. */
async function walletText(
  playerId: string,
): Promise<{ balance: string; held: string; exposure: string }> {
  const state = await walletState(db.pool, playerId);
  return {
    balance: state.balance.toString(),
    held: state.held.toString(),
    exposure: state.exposure.toString(),
  };
}

function violation(fields: {
  kind: string;
  playerId?: string;
  eventId?: string;
  shard?: number;
  expected?: string;
  actual: string;
}): object {
  return {
    kind: fields.kind,
    playerId: fields.playerId ?? null,
    eventId: fields.eventId ?? null,
    shard: fields.shard ?? null,
    expected: fields.expected ?? null,
    actual: fields.actual,
  };
}

describe('T140: reconciliation checks the daily loss counter of today against the ledger', () => {
  it('a counter that drifted from the ledger is a DAILY_LOSS_MISMATCH', async () => {
    // rc-lost was charged 10.00 today and received nothing.
    const report = await reconcileCorrupted(async (client) => {
      await client.query('UPDATE player_daily_loss SET net = net + 500 WHERE player_id = $1', [
        'rc-lost',
      ]);
    });

    expect(report.mismatches).toBe(1);
    expect(report.violations).toEqual([
      violation({
        kind: 'DAILY_LOSS_MISMATCH',
        playerId: 'rc-lost',
        expected: '1000',
        actual: '1500',
      }),
    ]);
  });

  it('a lost counter row is a DAILY_LOSS_MISMATCH', async () => {
    const report = await reconcileCorrupted(async (client) => {
      await client.query('DELETE FROM player_daily_loss WHERE player_id = $1', ['rc-lost']);
    });

    expect(report.violations).toEqual([
      violation({
        kind: 'DAILY_LOSS_MISMATCH',
        playerId: 'rc-lost',
        expected: '1000',
        actual: '0',
      }),
    ]);
  });
});

describe('spec 003 CA-11: reconciliation detects corrupted data: wallet amounts', () => {
  it('a balance changed without a ledger row is a BALANCE_MISMATCH of that player', async () => {
    const wallet = await walletText('rc-won');

    const report = await reconcileCorrupted(async (client) => {
      await client.query('UPDATE wallets SET balance = balance + 500 WHERE player_id = $1', [
        'rc-won',
      ]);
    });

    expect(report.status).toBe('MISMATCH');
    expect(report.mismatches).toBe(1);
    expect(report.violations).toEqual([
      violation({
        kind: 'BALANCE_MISMATCH',
        playerId: 'rc-won',
        expected: wallet.balance,
        actual: (BigInt(wallet.balance) + 500n).toString(),
      }),
    ]);
  });

  it('a held amount changed without a ledger row is a HELD_MISMATCH and an OPEN_HOLDS_MISMATCH', async () => {
    const wallet = await walletText('rc-open');
    const corrupted = (BigInt(wallet.held) + 100n).toString();

    const report = await reconcileCorrupted(async (client) => {
      await client.query('UPDATE wallets SET held = held + 100 WHERE player_id = $1', ['rc-open']);
    });

    expect(report.status).toBe('MISMATCH');
    expect(report.mismatches).toBe(2);
    expect(report.violations).toEqual(
      expect.arrayContaining([
        violation({
          kind: 'HELD_MISMATCH',
          playerId: 'rc-open',
          expected: wallet.held,
          actual: corrupted,
        }),
        violation({
          kind: 'OPEN_HOLDS_MISMATCH',
          playerId: 'rc-open',
          expected: wallet.held,
          actual: corrupted,
        }),
      ]),
    );
  });
});

describe('spec 003 CA-11: reconciliation detects corrupted data: ledger and exposure counters', () => {
  it('a ledger row without the wallet change is a BALANCE_MISMATCH of that player', async () => {
    const wallet = await walletText('rc-lost');

    const report = await reconcileCorrupted(async (client) => {
      await client.query(
        `INSERT INTO ledger (player_id, reserve_id, kind, balance_delta, held_delta)
         SELECT player_id, reserve_id, 'PAYOUT', 700, 0 FROM bets WHERE player_id = $1`,
        ['rc-lost'],
      );
    });

    expect(report.status).toBe('MISMATCH');
    expect(report.violations).toEqual([
      violation({
        kind: 'BALANCE_MISMATCH',
        playerId: 'rc-lost',
        expected: (BigInt(wallet.balance) + 700n).toString(),
        actual: wallet.balance,
      }),
    ]);
  });

  it('an exposure counter that drifted from the open bets is an EXPOSURE_MISMATCH', async () => {
    const wallet = await walletText('rc-debited');

    const report = await reconcileCorrupted(async (client) => {
      await client.query('UPDATE wallets SET exposure = exposure - 1 WHERE player_id = $1', [
        'rc-debited',
      ]);
    });

    expect(report.violations).toEqual([
      violation({
        kind: 'EXPOSURE_MISMATCH',
        playerId: 'rc-debited',
        expected: wallet.exposure,
        actual: (BigInt(wallet.exposure) - 1n).toString(),
      }),
    ]);
  });
});

describe('spec 003 CA-11: reconciliation detects corrupted data: negative amounts', () => {
  it('a negative balance (constraints dropped) is reported as NEGATIVE_BALANCE', async () => {
    const report = await reconcileCorrupted(async (client) => {
      await client.query('ALTER TABLE wallets DROP CONSTRAINT wallets_balance_non_negative');
      await client.query('ALTER TABLE wallets DROP CONSTRAINT wallets_held_within_balance');
      await client.query('UPDATE wallets SET balance = -1 WHERE player_id = $1', ['rc-void']);
    });

    // rc-void holds nothing, so its available amount (balance - held) is negative too.
    expect(report.status).toBe('MISMATCH');
    expect(report.negativeBalances).toBe(2);
    expect(report.violations).toEqual(
      expect.arrayContaining([
        violation({ kind: 'NEGATIVE_BALANCE', playerId: 'rc-void', actual: '-1' }),
        violation({ kind: 'NEGATIVE_AVAILABLE', playerId: 'rc-void', actual: '-1' }),
      ]),
    );
  });

  it('a hold above the balance is reported as NEGATIVE_AVAILABLE', async () => {
    const report = await reconcileCorrupted(async (client) => {
      await client.query('ALTER TABLE wallets DROP CONSTRAINT wallets_held_within_balance');
      await client.query('UPDATE wallets SET balance = 999 WHERE player_id = $1', ['rc-open']);
    });

    const held = (await walletState(db.pool, 'rc-open')).held;
    expect(report.negativeBalances).toBe(1);
    expect(report.violations).toEqual(
      expect.arrayContaining([
        violation({
          kind: 'NEGATIVE_AVAILABLE',
          playerId: 'rc-open',
          actual: (999n - held).toString(),
        }),
      ]),
    );
  });
});

describe('spec 003 CA-11: reconciliation detects corrupted data: risk caps', () => {
  it('player exposure above the cap is a PLAYER_EXPOSURE_ABOVE_CAP with the cap and the value', async () => {
    const report = await reconcileCorrupted(async (client) => {
      await client.query('UPDATE wallets SET exposure = $2 WHERE player_id = $1', [
        'rc-won',
        (PLAYER_EXPOSURE_CAP + 1n).toString(),
      ]);
    });

    expect(report.status).toBe('MISMATCH');
    expect(report.exposureBreaches).toBe(1);
    expect(report.violations).toEqual(
      expect.arrayContaining([
        violation({
          kind: 'PLAYER_EXPOSURE_ABOVE_CAP',
          playerId: 'rc-won',
          expected: PLAYER_EXPOSURE_CAP.toString(),
          actual: (PLAYER_EXPOSURE_CAP + 1n).toString(),
        }),
      ]),
    );
  });

  it('event liability above the cap is an EVENT_LIABILITY_ABOVE_CAP of that event', async () => {
    const report = await reconcileCorrupted(async (client) => {
      await client.query('UPDATE event_liability SET used = $2 WHERE event_id = $1', [
        'RC-E1',
        (EVENT_LIABILITY_CAP + 1n).toString(),
      ]);
    });

    expect(report.status).toBe('MISMATCH');
    expect(report.exposureBreaches).toBe(1);
    expect(report.violations).toEqual(
      expect.arrayContaining([
        violation({
          kind: 'EVENT_LIABILITY_ABOVE_CAP',
          eventId: 'RC-E1',
          expected: EVENT_LIABILITY_CAP.toString(),
          actual: (EVENT_LIABILITY_CAP + 1n).toString(),
        }),
        expect.objectContaining({ kind: 'EVENT_LIABILITY_MISMATCH', eventId: 'RC-E1', shard: 0 }),
      ]),
    );
  });
});

describe('spec 003 CA-11: reconciliation detects corrupted data: the test helper', () => {
  it('after every rollback the data reconciles again', async () => {
    await expect(assertReconciled(db.pool)).resolves.toMatchObject({ status: 'OK' });
  });

  it('assertReconciled throws with the violation list on corrupted data', async () => {
    const client = await db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('UPDATE wallets SET balance = balance + 1 WHERE player_id = $1', [
        'rc-cancel',
      ]);
      await expect(assertReconciled(client)).rejects.toThrow(/BALANCE_MISMATCH[\s\S]*rc-cancel/);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});

describe('spec 003 CA-11: GET /v1/backoffice/reconciliation', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    app = await startApi(db.url);
  }, 60_000);

  afterAll(async () => {
    await app.close();
  });

  it('answers 200 with exactly the contract Reconciliation shape (operator session, T12)', async () => {
    const cookie = await login(app, DEMO_VIEWER);
    const response = await call(app, 'GET', '/v1/backoffice/reconciliation', { cookie });

    expect(response.status).toBe(200);
    const body = ReconciliationSchema.strict().parse(response.body);
    expect(body).toMatchObject({
      status: 'OK',
      walletsChecked: PLAYERS.length,
      mismatches: 0,
      negativeBalances: 0,
      exposureBreaches: 0,
    });
  });
});

describe('D113 (T13): caps are compared with max(stored counter, open-bet total)', () => {
  it('a player breach hidden by a lost update of the exposure counter is still a PLAYER_EXPOSURE_ABOVE_CAP', async () => {
    const report = await reconcileCorrupted(async (client) => {
      // The open bet really carries more than the cap, while the counter (lost update) says less.
      await client.query(
        `UPDATE bets SET potential_payout = stake + $2::bigint WHERE reserve_id = $1`,
        [OPEN_BET.current?.reserveId, (PLAYER_EXPOSURE_CAP + 1n).toString()],
      );
    });

    expect(report.status).toBe('MISMATCH');
    expect(report.exposureBreaches).toBe(1);
    expect(report.mismatches).toBeGreaterThanOrEqual(1); // the counter no longer matches either
    expect(report.violations).toEqual(
      expect.arrayContaining([
        violation({
          kind: 'PLAYER_EXPOSURE_ABOVE_CAP',
          playerId: 'rc-open',
          expected: PLAYER_EXPOSURE_CAP.toString(),
          actual: (PLAYER_EXPOSURE_CAP + 1n).toString(),
        }),
        expect.objectContaining({ kind: 'EXPOSURE_MISMATCH', playerId: 'rc-open' }),
      ]),
    );
  });

  it('an event breach hidden by a lost update of the liability rows is still an EVENT_LIABILITY_ABOVE_CAP', async () => {
    const report = await reconcileCorrupted(async (client) => {
      await client.query(
        `UPDATE bets SET potential_payout = stake + $2::bigint WHERE reserve_id = $1`,
        [OPEN_BET.current?.reserveId, (EVENT_LIABILITY_CAP + 1n).toString()],
      );
    });

    expect(report.violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'EVENT_LIABILITY_ABOVE_CAP',
          eventId: 'RC-E1',
          expected: EVENT_LIABILITY_CAP.toString(),
        }),
        expect.objectContaining({ kind: 'EVENT_LIABILITY_MISMATCH', eventId: 'RC-E1' }),
      ]),
    );
    const breach = report.violations.find(
      (item) => item.kind === 'EVENT_LIABILITY_ABOVE_CAP' && item.eventId === 'RC-E1',
    );
    expect(BigInt(breach?.actual ?? '0')).toBeGreaterThan(EVENT_LIABILITY_CAP);
    expect(report.exposureBreaches).toBeGreaterThanOrEqual(1);
  });
});
