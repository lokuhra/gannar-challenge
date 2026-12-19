import type { Selection } from 'contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { acceptedBet, operationsServiceFor, settleRequest } from './operations-helpers';
import { useReconciliation } from './reconciliation-helper';
import { reserve, reserveRequest, reserveServiceFor, selection } from './reserve-helpers';

// T47a C1 / T47b N2: once a player settles a demo event, that player knows the outcome of the
// instance; nothing may be bet by that player on it again. The closing is per player (nobody else
// is locked out), written in the transaction of the settle and serialised with the reserve (N3).
const db = useTestDatabase();
useReconciliation(db);
let service: ReturnType<typeof reserveServiceFor>;
let operations: ReturnType<typeof operationsServiceFor>;
const demo = (id: string, market = 'm1'): Selection => selection(id, '2.00', { market });

beforeAll(async () => {
  service = reserveServiceFor(db.pool);
  operations = operationsServiceFor(db.pool);
  for (const id of ['ec-1', 'ec-2', 'ec-3', 'ec-4']) await createPlayer(db.pool, id, 100_000n);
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
  it('rejects a bet of the same player on a settled catalogue event with EVENT_CLOSED and records the decision', async () => {
    await placeAndSettle('ec-1', 'LM-05');
    const response = await reserve(
      service,
      reserveRequest({ playerId: 'ec-1', stake: '1.00', selections: [demo('LM-05', 'm2')] }),
    );
    expect(response.decision).toBe('REJECTED');
    expect(response.reasonCodes).toEqual(['EVENT_CLOSED']);
    const { rows } = await db.pool.query(
      `SELECT 1 FROM decisions WHERE reserve_id = $1 AND 'EVENT_CLOSED' = ANY(reason_codes)`,
      [response.reserveId],
    );
    expect(rows).toHaveLength(1);
    expect(
      (await db.pool.query('SELECT held FROM wallets WHERE player_id = $1', ['ec-1'])).rows[0],
    ).toEqual({ held: '0' });
  });

  it('does not lock any other player out of the event (N2)', async () => {
    const other = await reserve(
      service,
      reserveRequest({ playerId: 'ec-2', stake: '1.00', selections: [demo('LM-05', 'm2b')] }),
    );
    expect(other.decision).toBe('ACCEPTED');
  });

  it('an accumulator with one closed leg is rejected as a whole', async () => {
    const response = await reserve(
      service,
      reserveRequest({
        playerId: 'ec-1',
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
  });

  it('the closing is of one instance: the next instance of the event is open again', async () => {
    await db.pool.query(
      `UPDATE closed_events SET instance = instance - 1 WHERE event_id = 'LM-05'`,
    );
    const response = await reserve(
      service,
      reserveRequest({ playerId: 'ec-1', stake: '1.00', selections: [demo('LM-05', 'm9')] }),
    );
    expect(response.decision).toBe('ACCEPTED');
  });
});

describe('the closing is serialised with the settle (N3)', () => {
  it('a reserve that races an uncommitted settle of the same player waits and is then rejected', async () => {
    const bet = await acceptedBet(service, {
      playerId: 'ec-4',
      stake: '1.00',
      selections: [demo('LM-09')],
    });
    const client = await db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT wallet_settle($1::jsonb, $2)', [
        JSON.stringify(settleRequest(bet, 'LOST')),
        'ab'.repeat(32),
      ]);
      let isDone = false;
      const racing = reserve(
        service,
        reserveRequest({ playerId: 'ec-4', stake: '1.00', selections: [demo('LM-09', 'm5')] }),
      ).finally(() => {
        isDone = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 400));
      expect(isDone, 'the reserve must wait for the settle').toBe(false);
      await client.query('COMMIT');
      const response = await racing;
      expect(response.decision).toBe('REJECTED');
      expect(response.reasonCodes).toEqual(['EVENT_CLOSED']);
    } finally {
      await client.query('ROLLBACK').catch(() => undefined);
      client.release();
    }
  });
});

describe('the SQL and TypeScript instances agree', () => {
  it('demo_event_instance equals instanceOf', async () => {
    const { instanceOf } = await import('contracts');
    // Catalogue slots (the first, one past 99, the last) at the instance boundaries (6 hours either
    // side of a kickoff, to the millisecond), and a minted id on its 90-minute grid (D161).
    const kickoff = Date.parse('2026-12-18T12:00:00.000Z');
    const edge = (id: string, hours: number, ms: number): string => {
      const slot = Number(id.slice(3)) - 1;
      const first = 1_767_571_200_000 + slot * 180_000;
      const cycles = Math.round((kickoff - first) / 43_200_000);
      return new Date(first + cycles * 43_200_000 + hours * 3_600_000 + ms).toISOString();
    };
    const ids = ['LM-01', 'LM-24', 'LM-99', 'LM-100', 'LM-144', 'LM-145', 'LM-240'];
    for (const id of [...ids, 'M-0123456789ab']) {
      const instants = [
        '2026-12-18T20:00:00.000Z',
        '2026-12-18T21:29:59.999Z',
        '2027-01-01T00:00:00.000Z',
        ...(id.startsWith('LM-')
          ? [-6, 6].flatMap((h) => [edge(id, h, -1), edge(id, h, 0), edge(id, h, 1)])
          : []),
      ];
      for (const at of instants) {
        const { rows } = await db.pool.query<{ n: string }>(
          'SELECT demo_event_instance($1, $2::timestamptz)::text AS n',
          [id, at],
        );
        expect(rows[0]?.n, `${id} ${at}`).toBe(String(instanceOf(id, new Date(at))));
      }
    }
  });
});
