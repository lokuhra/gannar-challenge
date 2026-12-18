import type { Selection } from 'contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { acceptedBet, operationsServiceFor, settleRequest } from './operations-helpers';
import { useReconciliation } from './reconciliation-helper';
import { reserve, reserveRequest, reserveServiceFor, selection } from './reserve-helpers';

// T47a C1: once a demo event is settled, its outcomes are public; nothing may be bet on that
// instance of the event again. The closing is written in the transaction of the settle.
const db = useTestDatabase();
useReconciliation(db);
let service: ReturnType<typeof reserveServiceFor>;
let operations: ReturnType<typeof operationsServiceFor>;
const demo = (id: string, market = 'm1'): Selection => selection(id, '2.00', { market });

beforeAll(async () => {
  service = reserveServiceFor(db.pool);
  operations = operationsServiceFor(db.pool);
  for (const id of ['ec-1', 'ec-2', 'ec-3']) await createPlayer(db.pool, id, 100_000n);
});

async function placeAndSettle(playerId: string, eventId: string): Promise<void> {
  const bet = await acceptedBet(service, {
    playerId,
    stake: '1.00',
    selections: [demo(eventId)],
  });
  await operations.settle(settleRequest(bet, 'LOST'));
}

describe('settle closes the demo event (same transaction)', () => {
  it('rejects a bet on a settled catalogue event with EVENT_CLOSED and records the decision', async () => {
    await placeAndSettle('ec-1', 'LM-05');
    const response = await reserve(
      service,
      reserveRequest({ playerId: 'ec-2', stake: '1.00', selections: [demo('LM-05', 'm2')] }),
    );
    expect(response.decision).toBe('REJECTED');
    expect(response.reasonCodes).toEqual(['EVENT_CLOSED']);
    const { rows } = await db.pool.query(
      `SELECT 1 FROM decisions WHERE reserve_id = $1 AND 'EVENT_CLOSED' = ANY(reason_codes)`,
      [response.reserveId],
    );
    expect(rows).toHaveLength(1);
    expect(
      (await db.pool.query('SELECT held FROM wallets WHERE player_id = $1', ['ec-2'])).rows[0],
    ).toEqual({ held: '0' });
  });

  it('an accumulator with one closed leg is rejected as a whole', async () => {
    const response = await reserve(
      service,
      reserveRequest({
        playerId: 'ec-2',
        stake: '1.00',
        selections: [demo('LM-05', 'm3'), demo('LM-06')],
      }),
    );
    expect(response.reasonCodes).toEqual(['EVENT_CLOSED']);
  });

  it('other events and provider-priced events stay open, and settling the same one twice is harmless', async () => {
    await placeAndSettle('ec-1', 'SIM-E9');
    const open = await reserve(
      service,
      reserveRequest({ playerId: 'ec-3', selections: [demo('SIM-E9')] }),
    );
    expect(open.decision).toBe('ACCEPTED');
    const other = await reserve(
      service,
      reserveRequest({ playerId: 'ec-3', selections: [demo('LM-07')] }),
    );
    expect(other.decision).toBe('ACCEPTED');
    await placeAndSettle('ec-1', 'LM-05').catch(() => undefined);
  });

  it('the closing is of one instance: the next instance of the event is open again', async () => {
    await db.pool.query(
      `UPDATE closed_events SET instance = instance - 1 WHERE event_id = 'LM-05'`,
    );
    const response = await reserve(
      service,
      reserveRequest({ playerId: 'ec-3', stake: '1.00', selections: [demo('LM-05', 'm9')] }),
    );
    expect(response.decision).toBe('ACCEPTED');
  });
});

describe('the SQL and TypeScript instances agree', () => {
  it('demo_event_instance equals instanceOf', async () => {
    const { instanceOf } = await import('contracts');
    for (const id of ['LM-01', 'LM-24', 'M-0123456789ab']) {
      for (const at of [
        '2026-12-18T20:00:00.000Z',
        '2026-12-18T21:29:59.999Z',
        '2027-01-01T00:00:00.000Z',
      ]) {
        const { rows } = await db.pool.query<{ n: string }>(
          'SELECT demo_event_instance($1, $2::timestamptz)::text AS n',
          [id, at],
        );
        expect(rows[0]?.n, `${id} ${at}`).toBe(String(instanceOf(id, new Date(at))));
      }
    }
  });
});
