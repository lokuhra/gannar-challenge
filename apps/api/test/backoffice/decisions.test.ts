import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  DecisionDetailSchema,
  DecisionSummarySchema,
  pageOf,
  ReserveResponseSchema,
  type DecisionSummary,
  type ReserveResponse,
} from 'contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { postWallet, startApi } from '../idempotency/http-app';
import { useReconciliation } from '../wallet/reconciliation-helper';
import { reserveRequest, selection } from '../wallet/reserve-helpers';
import { call, DEMO_VIEWER, expectError, login } from './backoffice-helpers';

// spec 004 back office "Decisions" and spec 002 CA-7/CA-9: per-bet decisions with filters, and a
// detail with the full explanation (limit checks, signals, rule-set version, stage timings).
const db = useTestDatabase();
useReconciliation(db);
let app: NestFastifyApplication;
let viewer: string;

const DECISIONS = '/v1/backoffice/decisions';
const PageSchema = pageOf(DecisionSummarySchema.strict());
const ALPHA = 'dc-alpha';
const BETA = 'dc-beta';
const decided: ReserveResponse[] = [];

async function bet(playerId: string, stake: string, eventId = 'E-1'): Promise<ReserveResponse> {
  const answer = await postWallet(
    app,
    'reserve',
    reserveRequest({ playerId, stake, selections: [selection(eventId)] }),
  );
  const response = ReserveResponseSchema.parse(answer.body);
  decided.push(response);
  return response;
}

beforeAll(async () => {
  app = await startApi(db.url);
  viewer = await login(app, DEMO_VIEWER);
  await createPlayer(db.pool, ALPHA, 100_000n);
  await createPlayer(db.pool, BETA, 100_000n);
  await bet(ALPHA, '10.00');
  await bet(BETA, '20.00');
  await bet(ALPHA, '700.00'); // STAKE_ABOVE_MAX
  await bet(BETA, '0.05'); // STAKE_BELOW_MIN
  await bet(ALPHA, '30.00');
}, 60_000);

afterAll(async () => {
  await app.close();
});

async function list(query = ''): Promise<{ items: DecisionSummary[]; nextCursor: string | null }> {
  const answer = await call(app, 'GET', `${DECISIONS}${query}`, { cookie: viewer });
  expect(answer.status).toBe(200);
  const page = PageSchema.parse(answer.body);
  return { items: page.items, nextCursor: page.nextCursor ?? null };
}

const reserveIdsOf = (items: readonly DecisionSummary[]): string[] =>
  items.map((item) => item.reserveId);

describe('GET /v1/backoffice/decisions', () => {
  it('lists decisions newest first with the contract summary', async () => {
    const { items, nextCursor } = await list();
    expect(reserveIdsOf(items)).toEqual(decided.map((item) => item.reserveId).reverse());
    expect(nextCursor).toBeNull();
    expect(items[0]).toMatchObject({
      playerId: ALPHA,
      decision: 'ACCEPTED',
      reasonCodes: [],
      riskLevel: 'LOW',
      stake: '30.00',
      potentialPayout: '60.00',
      betState: 'RESERVED',
    });
    expect(items[2]).toMatchObject({ decision: 'REJECTED', betState: null });
  });

  it('filters by player, reserve id, decision, reason code and time', async () => {
    expect((await list(`?playerId=${BETA}`)).items.map((item) => item.stake)).toEqual([
      '0.05',
      '20.00',
    ]);
    const first = decided[0];
    expect(reserveIdsOf((await list(`?reserveId=${first?.reserveId ?? ''}`)).items)).toEqual([
      first?.reserveId,
    ]);
    expect((await list('?decision=REJECTED')).items).toHaveLength(2);
    const belowMin = (await list('?reasonCode=STAKE_BELOW_MIN')).items;
    expect(belowMin).toMatchObject([{ playerId: BETA, reasonCodes: ['STAKE_BELOW_MIN'] }]);
    expect((await list(`?playerId=${ALPHA}&decision=ACCEPTED`)).items).toHaveLength(2);

    const future = new Date(Date.now() + 60_000).toISOString();
    const past = new Date(Date.now() - 3_600_000).toISOString();
    expect((await list(`?from=${encodeURIComponent(future)}`)).items).toHaveLength(0);
    expect((await list(`?from=${encodeURIComponent(past)}`)).items).toHaveLength(5);
    expect((await list(`?to=${encodeURIComponent(past)}`)).items).toHaveLength(0);
  });
});

describe('GET /v1/backoffice/decisions paging and validation', () => {
  it('pages with a cursor without gaps or duplicates', async () => {
    const seen: string[] = [];
    let query = '?limit=2';
    for (let page = 0; page < 5; page += 1) {
      const { items, nextCursor } = await list(query);
      seen.push(...reserveIdsOf(items));
      if (nextCursor === null) break;
      query = `?limit=2&cursor=${encodeURIComponent(nextCursor)}`;
    }
    expect(seen).toEqual(decided.map((item) => item.reserveId).reverse());
  });

  it('answers 400 for malformed filters and cursors', async () => {
    for (const query of [
      '?decision=MAYBE',
      '?reasonCode=NOPE',
      '?from=yesterday',
      '?playerId=bad%20id',
      '?cursor=xyz',
      '?unknown=1',
    ]) {
      expectError(
        await call(app, 'GET', `${DECISIONS}${query}`, { cookie: viewer }),
        400,
        'VALIDATION_FAILED',
      );
    }
  });
});

describe('GET /v1/backoffice/decisions/{decisionId}', () => {
  it('explains a rejection: limit checks, signals, rule-set version, timings, balances', async () => {
    const rejected = decided[2];
    const answer = await call(app, 'GET', `${DECISIONS}/${rejected?.decisionId ?? ''}`, {
      cookie: viewer,
    });
    expect(answer.status).toBe(200);
    const detail = DecisionDetailSchema.strict().parse(answer.body);
    expect(detail).toMatchObject({
      decisionId: rejected?.decisionId,
      playerId: ALPHA,
      decision: 'REJECTED',
      reasonCodes: ['STAKE_ABOVE_MAX'],
      ruleSetVersion: 1,
      requestCountForPlayer: 2,
      selections: [{ eventId: 'E-1', market: 'Match winner', odds: '2.00', isLive: false }],
      betState: null,
    });
    expect(detail.limitChecks).toContainEqual({
      code: 'STAKE_ABOVE_MAX',
      value: '700.00',
      limit: '500.00',
      isPassed: false,
    });
    expect(detail.balanceBefore).toEqual(detail.balanceAfter);
    expect(detail.timings.totalMs).toBeGreaterThanOrEqual(detail.timings.dbMs);
    expect(Array.isArray(detail.signals)).toBe(true);
  });

  it('answers 404 for an unknown or malformed decision id', async () => {
    expectError(
      await call(app, 'GET', `${DECISIONS}/00000000-0000-4000-8000-000000000000`, {
        cookie: viewer,
      }),
      404,
      'NOT_FOUND',
    );
    expectError(
      await call(app, 'GET', `${DECISIONS}/not-a-uuid`, { cookie: viewer }),
      404,
      'NOT_FOUND',
    );
  });
});
