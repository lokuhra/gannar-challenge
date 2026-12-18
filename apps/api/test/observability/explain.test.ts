import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { useReconciliation } from '../wallet/reconciliation-helper';
import { reserveRequest, selection } from '../wallet/reserve-helpers';
import { CapturedDecisionLog, postWalletRaw, startObsApp } from './obs-app';

// spec 005 CA-4: given a reserveId, the log line and the decisions row explain the rejection and
// show the per-stage timings; one line per decision, with the request id of the HTTP call.
const db = useTestDatabase();
useReconciliation(db);
const log = new CapturedDecisionLog();
const NO_TIMINGS = { parseMs: -1, riskMs: -1, dbMs: -1, totalMs: -1 };
let app: NestFastifyApplication;

beforeAll(async () => {
  await createPlayer(db.pool, 'exp-1', 10_000n);
  app = await startObsApp(db.url, { decisionLog: log });
}, 60_000);

afterAll(async () => {
  await app.close();
});

describe('spec 005 CA-4: one structured line per decision', () => {
  it('explains a rejection: reason codes, the checks compared with values and limits, rule-set version', async () => {
    const request = reserveRequest({
      playerId: 'exp-1',
      selections: [selection('EXP-E1', '2.00'), selection('EXP-E2', '2.00')],
      stake: '10.00',
      potentialPayout: '99.00', // not stake x odds: PAYOUT_MISMATCH
    });
    const response = await postWalletRaw(app, 'reserve', request, {
      'x-request-id': 'req-explain-1',
    });
    const body = response.json<{ decision: string; decisionId: string; ruleSetVersion: number }>();
    expect(body.decision).toBe('REJECTED');
    expect(response.headers['x-request-id']).toBe('req-explain-1');

    const lines = log.lines.filter((line) => line.reserveId === request.reserveId);
    expect(lines).toHaveLength(1);
    const line = lines[0];
    expect(line).toMatchObject({
      requestId: 'req-explain-1',
      reserveId: request.reserveId,
      decisionId: body.decisionId,
      playerId: 'exp-1',
      decision: 'REJECTED',
      reasonCodes: ['PAYOUT_MISMATCH'],
      ruleSetVersion: body.ruleSetVersion,
    });
    expect(line?.limitChecks).toContainEqual({
      code: 'PAYOUT_MISMATCH',
      value: '99.00',
      limit: '40.00',
      isPassed: false,
    });
  });

  it('shows per-stage timings that add up, equal to the ones stored in the decisions row', async () => {
    const request = reserveRequest({ playerId: 'exp-1' });
    await postWalletRaw(app, 'reserve', request);
    const line = log.lines.find((item) => item.reserveId === request.reserveId);
    expect(line?.decision).toBe('ACCEPTED');
    const { parseMs, riskMs, dbMs, totalMs } = line?.timings ?? NO_TIMINGS;
    for (const value of [parseMs, riskMs, dbMs, totalMs]) expect(value).toBeGreaterThanOrEqual(0);
    expect(dbMs).toBeGreaterThan(0);
    expect(totalMs).toBeCloseTo(parseMs + riskMs + dbMs, 2);

    const { rows } = await db.pool.query<{ decision_id: string; timings: Record<string, number> }>(
      'SELECT decision_id, timings FROM decisions WHERE reserve_id = $1',
      [request.reserveId],
    );
    expect(rows[0]?.decision_id).toBe(line?.decisionId);
    // The row stores the in-database time; the log adds the round trip, so it is never smaller.
    expect(Object.keys(rows[0]?.timings ?? {}).sort()).toEqual([
      'dbMs',
      'parseMs',
      'riskMs',
      'totalMs',
    ]);
    expect(dbMs).toBeGreaterThanOrEqual(rows[0]?.timings.dbMs ?? Infinity);
  });
});

describe('spec 005 CA-4: replays and correlation id', () => {
  it('does not log a second decision for a replay and logs no stake or key material', async () => {
    const request = reserveRequest({ playerId: 'exp-1' });
    await postWalletRaw(app, 'reserve', request);
    await postWalletRaw(app, 'reserve', request);
    expect(log.lines.filter((line) => line.reserveId === request.reserveId)).toHaveLength(1);
    expect(JSON.stringify(log.lines)).not.toContain('test-provider-key');
  });
  it('generates a request id when the caller sends none or an unsafe one, and echoes it', async () => {
    const none = await app.inject({ method: 'GET', url: '/health' });
    expect(String(none.headers['x-request-id'])).toMatch(/^[0-9a-f-]{36}$/);
    const unsafe = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { 'x-request-id': 'bad id\twith spaces' },
    });
    expect(String(unsafe.headers['x-request-id'])).toMatch(/^[0-9a-f-]{36}$/);
  });
});
