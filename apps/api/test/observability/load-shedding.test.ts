import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { ErrorSchema } from 'contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DatabaseService } from '../../src/database/database.service';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { useReconciliation } from '../wallet/reconciliation-helper';
import { reserveRequest } from '../wallet/reserve-helpers';
import { postWalletRaw, startObsApp } from './obs-app';

// T13: load shedding. When the connection pool queue passes the threshold the API answers
// 503 OVERLOADED + Retry-After at once instead of queueing without bound; probes still answer.
const db = useTestDatabase();
useReconciliation(db);
const THRESHOLD = 2;
let app: NestFastifyApplication;

beforeAll(async () => {
  await createPlayer(db.pool, 'shed-1', 10_000n);
  app = await startObsApp(db.url, {
    env: { DB_POOL_MAX: '2', LOAD_SHED_QUEUE: String(THRESHOLD) },
  });
}, 60_000);

afterAll(async () => {
  await app.close();
});

async function waitFor(condition: () => boolean): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('condition not reached');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe('load shedding', () => {
  it('sheds with 503 OVERLOADED and Retry-After past the queue threshold, keeps probes, then recovers', async () => {
    const pool = app.get(DatabaseService).pool;
    // The rule-set listener keeps one of the two connections: taking the other queues everything.
    const hold = await pool.connect();
    const queued: ReturnType<typeof postWalletRaw>[] = [];
    try {
      for (let index = 0; index <= THRESHOLD; index += 1) {
        queued.push(postWalletRaw(app, 'reserve', reserveRequest({ playerId: 'shed-1' })));
        await waitFor(() => pool.waitingCount === index + 1);
      }
      expect(pool.waitingCount).toBe(THRESHOLD + 1);

      const shed = await postWalletRaw(app, 'reserve', reserveRequest({ playerId: 'shed-1' }));
      expect(shed.statusCode).toBe(503);
      expect(shed.headers['retry-after']).toBe('1');
      expect(ErrorSchema.parse(shed.json())).toMatchObject({ code: 'OVERLOADED' });
      expect(shed.headers['x-request-id']).toBeTruthy();
      expect(pool.waitingCount).toBe(THRESHOLD + 1); // the shed request never queued

      expect((await app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);
      const metrics = await app.inject({ method: 'GET', url: '/metrics' });
      expect(metrics.statusCode).toBe(200);
      expect(metrics.body).toMatch(/gannar_requests_shed_total 1\b/);
    } finally {
      hold.release();
    }
    const answers = await Promise.all(queued);
    expect(answers.map((answer) => answer.statusCode)).toEqual([200, 200, 200]);

    const after = await postWalletRaw(app, 'reserve', reserveRequest({ playerId: 'shed-1' }));
    expect(after.statusCode).toBe(200);
  });
});
