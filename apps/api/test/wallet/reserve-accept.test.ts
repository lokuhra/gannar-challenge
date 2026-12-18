import { ReserveResponseSchema, type ReserveResponse } from 'contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { useReconciliation } from './reconciliation-helper';
import {
  countRows,
  eventLiabilityUsed,
  isLedgerConsistent,
  reserve,
  reserveRequest,
  reserveServiceFor,
  selection,
  walletState,
} from './reserve-helpers';

// spec 003 money model (reserve ACCEPTED: held += stake, ledger HOLD) and idempotency basics.
const db = useTestDatabase();
// spec 003 CA-11: the whole database reconciles after every test of this file.
useReconciliation(db);
const HOLD_TTL_MS = 120_000;

beforeAll(async () => {
  await createPlayer(db.pool, 'acc-1', 10_000n);
  await createPlayer(db.pool, 'acc-2', 10_000n);
  await createPlayer(db.pool, 'acc-3', 10_000n);
});

// payout 10.00 x 2.30 x 4.00 = 92.00 -> net liability 82.00
const request = reserveRequest({
  playerId: 'acc-1',
  stake: '10.00',
  selections: [selection('EV-A', '2.30'), selection('EV-B', '4.00', { isLive: true })],
});
let response: ReserveResponse;

beforeAll(async () => {
  response = await reserve(reserveServiceFor(db.pool), request);
});

describe('reserve accepted: response and wallet', () => {
  it('answers a contract ReserveResponse with the held balance and the hold expiry', () => {
    expect(ReserveResponseSchema.parse(response)).toEqual(response);
    expect(response).toMatchObject({
      reserveId: request.reserveId,
      decision: 'ACCEPTED',
      reasonCodes: [],
      riskLevel: 'LOW',
      ruleSetVersion: 1,
      idempotentReplay: false,
      balance: {
        playerId: 'acc-1',
        currency: 'USD',
        total: '100.00',
        held: '10.00',
        available: '90.00',
      },
    });
    const expiresInMs = Date.parse(response.holdExpiresAt ?? '') - Date.parse(response.decidedAt);
    expect(expiresInMs).toBeGreaterThanOrEqual(HOLD_TTL_MS - 1_000);
    expect(expiresInMs).toBeLessThanOrEqual(HOLD_TTL_MS + 1_000);
  });

  it('holds the stake and adds the net liability to the player exposure', async () => {
    expect(await walletState(db.pool, 'acc-1')).toEqual({
      balance: 10_000n,
      held: 1_000n,
      exposure: 8_200n,
    });
    expect(await isLedgerConsistent(db.pool, 'acc-1')).toBe(true);
  });
});

describe('reserve accepted: rows written', () => {
  it('writes exactly one HOLD ledger row', async () => {
    const { rows } = await db.pool.query(
      'SELECT kind, balance_delta, held_delta FROM ledger WHERE reserve_id = $1',
      [request.reserveId],
    );
    expect(rows).toEqual([{ kind: 'HOLD', balance_delta: '0', held_delta: '1000' }]);
  });

  it('stores the RESERVED bet with its events and live flag', async () => {
    const { rows } = await db.pool.query(
      `SELECT state, stake, net_liability, event_ids::text[] AS event_ids, is_live
       FROM bets WHERE reserve_id = $1`,
      [request.reserveId],
    );
    expect(rows).toEqual([
      {
        state: 'RESERVED',
        stake: '1000',
        net_liability: '8200',
        event_ids: ['EV-A', 'EV-B'],
        is_live: true,
      },
    ]);
  });

  it('charges the net liability to every event and writes the decision', async () => {
    expect(await eventLiabilityUsed(db.pool, 'EV-A')).toBe(8_200n);
    expect(await eventLiabilityUsed(db.pool, 'EV-B')).toBe(8_200n);
    const { rows } = await db.pool.query(
      'SELECT decision_id, decision FROM decisions WHERE reserve_id = $1',
      [request.reserveId],
    );
    expect(rows).toEqual([{ decision_id: response.decisionId, decision: 'ACCEPTED' }]);
  });
});

describe('reserve event liability', () => {
  it('charges the full net liability to each distinct event of the bet', async () => {
    const service = reserveServiceFor(db.pool);
    const request = reserveRequest({
      playerId: 'acc-3',
      stake: '1.00',
      selections: [
        selection('EV-SAME', '2.00'),
        selection('EV-OTHER', '3.00', { market: 'Over 2.5 goals' }),
      ],
    });

    const response = await reserve(service, request);

    expect(response.decision).toBe('ACCEPTED');
    expect(await eventLiabilityUsed(db.pool, 'EV-SAME')).toBe(500n);
    expect(await eventLiabilityUsed(db.pool, 'EV-OTHER')).toBe(500n);
  });
});

describe('reserve idempotency', () => {
  it('returns the stored response on a replay and moves no money', async () => {
    const service = reserveServiceFor(db.pool);
    const request = reserveRequest({ playerId: 'acc-2', stake: '5.00' });

    const first = await reserve(service, request);
    const replay = await reserve(service, request);

    expect(replay).toEqual({ ...first, idempotentReplay: true });
    expect(await walletState(db.pool, 'acc-2')).toMatchObject({ held: 500n });
    expect(await countRows(db.pool, 'ledger', 'acc-2')).toBe(1);
    expect(await countRows(db.pool, 'decisions', 'acc-2')).toBe(1);
  });

  it('reports a conflict for the same reserveId with a different payload and changes nothing', async () => {
    const service = reserveServiceFor(db.pool);
    const request = reserveRequest({ playerId: 'acc-2', stake: '1.00' });
    await reserve(service, request);
    const before = await walletState(db.pool, 'acc-2');

    const outcome = await service.reserve({ ...request, stake: '2.00', potentialPayout: '4.00' });

    expect(outcome.kind).toBe('CONFLICT');
    expect(await walletState(db.pool, 'acc-2')).toEqual(before);
    expect(await countRows(db.pool, 'ledger', 'acc-2')).toBe(2);
  });
});
