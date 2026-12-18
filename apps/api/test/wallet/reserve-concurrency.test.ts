import type { ReserveResponse } from 'contracts';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase, createTestPool } from '../db/test-database';
import { useReconciliation } from './reconciliation-helper';
import {
  countRows,
  eventLiabilityUsed,
  isLedgerConsistent,
  publishRuleSet,
  reserve,
  reserveRequest,
  reserveServiceFor,
  selection,
  walletState,
} from './reserve-helpers';

// conventions/03: the wallet row lock and the conditional event-liability update are the arbiters
// of concurrency. spec 003 CA-2/CA-3 and spec 002 CA-2/CA-3/CA-3b are fully covered by T06/T11;
// these are the T04 guards that the reserve function itself never overdraws or double-holds.
const db = useTestDatabase();
// spec 003 CA-11: the whole database reconciles after every test of this file.
useReconciliation(db);
const CONCURRENCY = 40;
let pool: Pool;

/** Rule set 2: v1 without the velocity cap getting in the way of a burst. */
const BURST_VERSION = 2;
/** Rule set 3: event liability cap 50.00, one shard (D016 K = 1). */
const SMALL_EVENT_CAP_VERSION = 3;
/** Rule set 4: event liability cap 50.00 over 4 shards, each capped at floor(cap / 4). */
const SHARDED_EVENT_CAP_VERSION = 4;

beforeAll(async () => {
  pool = createTestPool(db.url, CONCURRENCY);
  await publishRuleSet(db.pool, BURST_VERSION, (rules) => ({
    ...rules,
    limits: { ...rules.limits, velocityPer10s: { base: '1000' } },
  }));
  await publishRuleSet(db.pool, SMALL_EVENT_CAP_VERSION, (rules) => ({
    ...rules,
    limits: {
      ...rules.limits,
      velocityPer10s: { base: '1000' },
      eventLiability: { base: '50.00' },
    },
  }));
  await publishRuleSet(db.pool, SHARDED_EVENT_CAP_VERSION, (rules) => ({
    ...rules,
    eventLiabilityShards: 4,
    limits: {
      ...rules.limits,
      velocityPer10s: { base: '1000' },
      eventLiability: { base: '50.00' },
    },
  }));
  for (let index = 0; index < CONCURRENCY; index += 1) {
    await createPlayer(db.pool, `ev-p${String(index)}`, 100_000n);
    await createPlayer(db.pool, `sh-p${String(index)}`, 100_000n);
    await createPlayer(db.pool, `mx-p${String(index)}`, 100_000n);
  }
  await createPlayer(db.pool, 'burst', 10_000n);
  await createPlayer(db.pool, 'storm', 10_000n);
}, 60_000);

afterAll(async () => {
  await pool.end();
});

function countDecisions(
  responses: readonly ReserveResponse[],
  decision: 'ACCEPTED' | 'REJECTED',
): number {
  return responses.filter((response) => response.decision === decision).length;
}

describe('concurrent reserves of one player', () => {
  it('never hold more than the balance: exactly balance / stake are accepted', async () => {
    const service = reserveServiceFor(pool, BURST_VERSION);
    const requests = Array.from({ length: CONCURRENCY }, () =>
      reserveRequest({ playerId: 'burst', stake: '10.00', selections: [selection('BURST-EV')] }),
    );

    const responses = await Promise.all(requests.map((request) => reserve(service, request)));

    expect(countDecisions(responses, 'ACCEPTED')).toBe(10);
    expect(countDecisions(responses, 'REJECTED')).toBe(CONCURRENCY - 10);
    for (const response of responses.filter((item) => item.decision === 'REJECTED')) {
      expect(response.reasonCodes).toEqual(['INSUFFICIENT_FUNDS']);
    }
    expect(await walletState(db.pool, 'burst')).toEqual({
      balance: 10_000n,
      held: 10_000n,
      exposure: 10_000n,
    });
    expect(await countRows(db.pool, 'ledger', 'burst')).toBe(10);
    expect(await isLedgerConsistent(db.pool, 'burst')).toBe(true);
  });

  it('the same reserveId sent concurrently holds once and every reply is the same decision', async () => {
    const service = reserveServiceFor(pool, BURST_VERSION);
    const request = reserveRequest({ playerId: 'storm', stake: '7.00' });

    const responses = await Promise.all(
      Array.from({ length: CONCURRENCY }, () => reserve(service, request)),
    );

    expect(new Set(responses.map((response) => response.decisionId)).size).toBe(1);
    expect(responses.filter((response) => !response.idempotentReplay)).toHaveLength(1);
    expect(countDecisions(responses, 'ACCEPTED')).toBe(CONCURRENCY);
    expect(await walletState(db.pool, 'storm')).toMatchObject({ held: 700n });
    expect(await countRows(db.pool, 'ledger', 'storm')).toBe(1);
    expect(await countRows(db.pool, 'decisions', 'storm')).toBe(1);
  });
});

describe('event liability under concurrent bets of many players (D016, strict)', () => {
  it('K = 1: never exceeds the cap by even one cent', async () => {
    const service = reserveServiceFor(pool, SMALL_EVENT_CAP_VERSION);
    // net liability 10.00 + 0.01 per bet: 4 fit under 50.00 (40.04), a 5th would make 50.05.
    const requests = Array.from({ length: CONCURRENCY }, (_, index) =>
      reserveRequest({
        playerId: `ev-p${String(index)}`,
        stake: '10.01',
        selections: [selection('HOT-EV', '2.00')],
      }),
    );

    const responses = await Promise.all(requests.map((request) => reserve(service, request)));

    expect(countDecisions(responses, 'ACCEPTED')).toBe(4);
    for (const response of responses.filter((item) => item.decision === 'REJECTED')) {
      expect(response.reasonCodes).toEqual(['EVENT_LIABILITY_LIMIT']);
    }
    expect(await eventLiabilityUsed(db.pool, 'HOT-EV')).toBe(4_004n);
  });

  it('K = 4: the sum of the shards never exceeds the cap', async () => {
    const service = reserveServiceFor(pool, SHARDED_EVENT_CAP_VERSION);
    const requests = Array.from({ length: CONCURRENCY }, (_, index) =>
      reserveRequest({
        playerId: `sh-p${String(index)}`,
        stake: '5.00',
        selections: [selection('SHARD-EV', '2.00')],
      }),
    );

    const responses = await Promise.all(requests.map((request) => reserve(service, request)));

    const used = await eventLiabilityUsed(db.pool, 'SHARD-EV');
    expect(used).toBeLessThanOrEqual(5_000n);
    expect(used).toBe(BigInt(countDecisions(responses, 'ACCEPTED')) * 500n);
    const { rows } = await db.pool.query<{ used: string }>(
      "SELECT used FROM event_liability WHERE event_id = 'SHARD-EV'",
    );
    for (const row of rows) expect(BigInt(row.used)).toBeLessThanOrEqual(1_250n);
  });

  it('multi-event bets of different players touching the same events in opposite orders do not deadlock', async () => {
    const service = reserveServiceFor(pool, BURST_VERSION);
    const requests = Array.from({ length: CONCURRENCY }, (_, index) =>
      reserveRequest({
        playerId: `mx-p${String(index)}`,
        stake: '1.00',
        selections:
          index % 2 === 0
            ? [selection('LOCK-A'), selection('LOCK-B')]
            : [selection('LOCK-B'), selection('LOCK-A')],
      }),
    );

    const responses = await Promise.all(requests.map((request) => reserve(service, request)));

    expect(countDecisions(responses, 'ACCEPTED')).toBe(CONCURRENCY);
    expect(await eventLiabilityUsed(db.pool, 'LOCK-A')).toBe(BigInt(CONCURRENCY) * 300n);
  });
});
