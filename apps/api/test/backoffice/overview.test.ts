import { request as httpRequest, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  DecisionSummarySchema,
  OverviewSchema,
  pageOf,
  ParkedEventSchema,
  ReconciliationSchema,
  ReserveResponseSchema,
} from 'contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { postWallet, startApi } from '../idempotency/http-app';
import { useReconciliation } from '../wallet/reconciliation-helper';
import { reserveRequest, setPlayerLevel } from '../wallet/reserve-helpers';
import { call, DEMO_VIEWER, expectError, login } from './backoffice-helpers';

// spec 004 back office "Overview" (requests per second, accept/reject split, p99, reconciliation
// status, dead-letter count), the SSE stream, reconciliation (spec 003 CA-11) and dead letters.
const db = useTestDatabase();
useReconciliation(db);
let app: NestFastifyApplication;
let viewer: string;
let baseUrl: string;

const PLAYER = 'ov-1';
const DeadLetterPageSchema = pageOf(ParkedEventSchema.strict());

beforeAll(async () => {
  app = await startApi(db.url);
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${String(address.port)}`;
  viewer = await login(app, DEMO_VIEWER);
  await createPlayer(db.pool, PLAYER);
  await createPlayer(db.pool, 'ov-2');
  await setPlayerLevel(db.pool, 'ov-2', 'HIGH');
  for (const stake of ['10.00', '11.00']) {
    await postWallet(app, 'reserve', reserveRequest({ playerId: PLAYER, stake }));
  }
  await postWallet(app, 'reserve', reserveRequest({ playerId: PLAYER, stake: '0.01' }));
  // Two dead letters, oldest first.
  for (const [reserveId, minutesAgo] of [
    ['DL-1', 10],
    ['DL-2', 5],
  ] as const) {
    await db.pool.query(
      `INSERT INTO dead_letters (operation, reserve_id, payload, payload_hash, reason, received_at, created_at)
       VALUES ('SETTLE', $1, $2, $3, 'INBOX_EXPIRED', now() - interval '25 hours',
               now() - make_interval(mins => $4))`,
      [reserveId, { reserveId, result: 'WON' }, Buffer.alloc(32, 3), minutesAgo],
    );
  }
}, 60_000);

afterAll(async () => {
  await app.close();
});

describe('GET /v1/backoffice/overview', () => {
  it('returns the live figures with the contract shape', async () => {
    const answer = await call(app, 'GET', '/v1/backoffice/overview', { cookie: viewer });
    expect(answer.status).toBe(200);
    const overview = OverviewSchema.strict().parse(answer.body);
    expect(overview).toMatchObject({
      acceptedLastMinute: 2,
      rejectedLastMinute: 1,
      rejectionsByReason: { STAKE_BELOW_MIN: 1 },
      playersByLevel: { LOW: 1, MEDIUM: 0, HIGH: 1, BLOCKED: 0 },
      reconciliationStatus: 'OK',
      deadLetterCount: 2,
      activeRuleSetVersion: 1,
    });
    expect(overview.requestsPerSecond).toBeGreaterThan(0);
    expect(overview.p99Ms).toBeGreaterThan(0);
    expect(overview.instances).toBeGreaterThanOrEqual(1);
  });
});

describe('GET /v1/backoffice/reconciliation (spec 003 CA-11)', () => {
  it('returns the contract counters behind the session', async () => {
    const answer = await call(app, 'GET', '/v1/backoffice/reconciliation', { cookie: viewer });
    expect(answer.status).toBe(200);
    expect(ReconciliationSchema.strict().parse(answer.body)).toMatchObject({
      status: 'OK',
      walletsChecked: 2,
      mismatches: 0,
      negativeBalances: 0,
      exposureBreaches: 0,
    });
  });
});

describe('GET /v1/backoffice/dead-letters', () => {
  it('lists dead letters newest first with the contract ParkedEvent shape', async () => {
    const answer = await call(app, 'GET', '/v1/backoffice/dead-letters', { cookie: viewer });
    expect(answer.status).toBe(200);
    const page = DeadLetterPageSchema.parse(answer.body);
    expect(page.items.map((item) => item.reserveId)).toEqual(['DL-2', 'DL-1']);
    expect(page.items[0]).toMatchObject({
      operation: 'SETTLE',
      payload: { reserveId: 'DL-2', result: 'WON' },
    });
    expect(typeof page.items[0]?.deadLetteredAt).toBe('string');
    expect(page.nextCursor).toBeNull();
  });

  it('pages with a cursor and answers 400 for a bad one', async () => {
    const first = DeadLetterPageSchema.parse(
      (await call(app, 'GET', '/v1/backoffice/dead-letters?limit=1', { cookie: viewer })).body,
    );
    expect(first.items.map((item) => item.reserveId)).toEqual(['DL-2']);
    const second = DeadLetterPageSchema.parse(
      (
        await call(
          app,
          'GET',
          `/v1/backoffice/dead-letters?limit=1&cursor=${encodeURIComponent(first.nextCursor ?? '')}`,
          { cookie: viewer },
        )
      ).body,
    );
    expect(second.items.map((item) => item.reserveId)).toEqual(['DL-1']);
    expectError(
      await call(app, 'GET', '/v1/backoffice/dead-letters?cursor=%7B%7D', { cookie: viewer }),
      400,
      'VALIDATION_FAILED',
    );
  });
});

interface SseEvent {
  readonly event: string;
  readonly data: unknown;
}

/** Opens the stream with the session cookie and collects events until `isDone` holds. */
async function collectEvents(
  isDone: (events: readonly SseEvent[]) => boolean,
  onOpen: () => Promise<void>,
): Promise<{ response: IncomingMessage; events: SseEvent[] }> {
  return new Promise((resolve, reject) => {
    const events: SseEvent[] = [];
    const request = httpRequest(`${baseUrl}/v1/backoffice/stream`, {
      headers: { cookie: viewer, accept: 'text/event-stream' },
    });
    const timer = setTimeout(() => {
      request.destroy();
      reject(new Error(`stream timeout; got ${JSON.stringify(events.map((item) => item.event))}`));
    }, 8_000);
    request.on('response', (response) => {
      let buffer = '';
      void onOpen();
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => {
        buffer += chunk;
        let boundary = buffer.indexOf('\n\n');
        while (boundary >= 0) {
          const block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const event = /^event: (.+)$/m.exec(block)?.[1];
          const data = /^data: (.+)$/m.exec(block)?.[1];
          if (event && data) events.push({ event, data: JSON.parse(data) as unknown });
          boundary = buffer.indexOf('\n\n');
        }
        if (isDone(events)) {
          clearTimeout(timer);
          request.destroy();
          resolve({ response, events });
        }
      });
    });
    request.on('error', (error) => {
      if (!isDone(events)) reject(error);
    });
    request.end();
  });
}

describe('GET /v1/backoffice/stream (SSE)', () => {
  it('sends overview events every second and a decision event per new decision', async () => {
    let reserveId = '';
    const { response, events } = await collectEvents(
      (received) =>
        received.filter((item) => item.event === 'overview').length >= 2 &&
        received.some(
          (item) =>
            item.event === 'decision' &&
            DecisionSummarySchema.parse(item.data).reserveId === reserveId,
        ),
      async () => {
        const request = reserveRequest({ playerId: PLAYER, stake: '12.00' });
        reserveId = request.reserveId;
        const answer = await postWallet(app, 'reserve', request);
        expect(ReserveResponseSchema.parse(answer.body).decision).toBe('ACCEPTED');
      },
    );
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/event-stream');
    expect(response.headers['cache-control']).toContain('no-cache');
    for (const item of events.filter((event) => event.event === 'overview')) {
      OverviewSchema.strict().parse(item.data);
    }
    const decision = events.find((item) => item.event === 'decision');
    expect(DecisionSummarySchema.strict().parse(decision?.data).playerId).toBe(PLAYER);
  }, 15_000);
});
