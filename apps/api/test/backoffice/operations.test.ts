import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { OperationsViewSchema } from 'contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { postWallet, startApi } from '../idempotency/http-app';
import { reserveRequest } from '../wallet/reserve-helpers';
import { call, DEMO_VIEWER, expectError, login } from './backoffice-helpers';

// T64: the live operations view. Everything is read from the decision log (every replica, a time window), never a
// money path: requests per second over the last 5 minutes, p50/p95/p99 per stage, rejections by reason, the 10
// slowest decisions.
const db = useTestDatabase();
let app: NestFastifyApplication;
let viewer: string;

beforeAll(async () => {
  app = await startApi(db.url);
  viewer = await login(app, DEMO_VIEWER);
  await createPlayer(db.pool, 'op-1');
  for (const stake of ['10.00', '11.00', '12.00']) {
    await postWallet(app, 'reserve', reserveRequest({ playerId: 'op-1', stake }));
  }
  await postWallet(app, 'reserve', reserveRequest({ playerId: 'op-1', stake: '0.01' }));
}, 60_000);

afterAll(async () => {
  await app.close();
});

describe('GET /v1/backoffice/operations', () => {
  it('answers the last five minutes in the contract shape', async () => {
    const answer = await call(app, 'GET', '/v1/backoffice/operations', { cookie: viewer });
    expect(answer.status).toBe(200);
    const view = OperationsViewSchema.strict().parse(answer.body);
    expect(view.windowSeconds).toBe(300);
    expect(view.requestsPerSecond).toHaveLength(30);
    const total = view.requestsPerSecond.reduce((sum, bucket) => sum + bucket.perSecond * 10, 0);
    expect(Math.round(total)).toBe(4);
    expect(view.accepted).toBe(3);
    expect(view.rejected).toBe(1);
    expect(view.rejectionsByReason).toEqual({ STAKE_BELOW_MIN: 1 });
  });

  it('has p50 <= p95 <= p99 for each of the four stages', async () => {
    const answer = await call(app, 'GET', '/v1/backoffice/operations', { cookie: viewer });
    const view = OperationsViewSchema.parse(answer.body);
    expect(view.stages.map((stage) => stage.stage)).toEqual(['parse', 'risk', 'db', 'total']);
    for (const stage of view.stages) {
      expect(stage.count).toBe(4);
      expect(stage.p50Ms).toBeLessThanOrEqual(stage.p95Ms);
      expect(stage.p95Ms).toBeLessThanOrEqual(stage.p99Ms);
    }
    const totalStage = view.stages.find((stage) => stage.stage === 'total');
    expect(totalStage?.p99Ms).toBeGreaterThan(0);
  });

  it('lists the slowest decisions first, with what explains them', async () => {
    const answer = await call(app, 'GET', '/v1/backoffice/operations', { cookie: viewer });
    const view = OperationsViewSchema.parse(answer.body);
    expect(view.worst.length).toBeGreaterThan(0);
    expect(view.worst.length).toBeLessThanOrEqual(10);
    const times = view.worst.map((item) => item.totalMs);
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    const rejected = view.worst.find((item) => item.decision === 'REJECTED');
    expect(rejected?.reasonCodes).toEqual(['STAKE_BELOW_MIN']);
    expect(rejected?.playerId).toBe('op-1');
  });

  it('keeps only the window and at most ten decisions', async () => {
    await db.pool.query(
      `INSERT INTO decisions (reserve_id, player_id, decision, reason_codes, risk_level, score, explanation,
                              rule_set_version, request_count, timings, created_at)
       SELECT 'OLD-' || n, 'op-1', 'ACCEPTED', '{}', 'LOW', 0,
              '{"currency":"USD","stake":"1.00","potentialPayout":"2.00","signals":[],"limitChecks":[],"selections":[]}',
              1, 1, '{"parseMs":1,"riskMs":1,"dbMs":1,"totalMs":9999}', now() - interval '10 minutes'
       FROM generate_series(1, 12) AS n`,
    );
    const answer = await call(app, 'GET', '/v1/backoffice/operations', { cookie: viewer });
    const view = OperationsViewSchema.parse(answer.body);
    expect(view.accepted).toBe(3);
    expect(view.worst.every((item) => item.totalMs < 9999)).toBe(true);
  });

  it('needs a session', async () => {
    expectError(await call(app, 'GET', '/v1/backoffice/operations'), 401, 'UNAUTHORIZED');
  });
});
