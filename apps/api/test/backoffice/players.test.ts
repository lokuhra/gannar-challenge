import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  pageOf,
  PlayerRiskDetailSchema,
  PlayerRiskSummarySchema,
  ReserveResponseSchema,
  type PlayerRiskSummary,
} from 'contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { postWallet, startApi } from '../idempotency/http-app';
import { useReconciliation } from '../wallet/reconciliation-helper';
import { reserveRequest, selection, setPlayerLevel } from '../wallet/reserve-helpers';
import { call, DEMO_OPERATOR, DEMO_VIEWER, expectError, login } from './backoffice-helpers';

// spec 004 back office "Players" (risk yes/no, level, score, signals, requests analysed, balance,
// exposure; detail with signal breakdown and bets) and spec 002 CA-8 override over HTTP.
const db = useTestDatabase();
useReconciliation(db);
let app: NestFastifyApplication;
let operator: string;
let viewer: string;

const PLAYERS = '/v1/backoffice/players';
const PageSchema = pageOf(PlayerRiskSummarySchema.strict());

const QUIET = 'pl-quiet';
const BUSY = 'pl-busy';
const HIGH = 'pl-high';
const OVERRIDDEN = 'pl-over';
const NAMED = 'pl-named';
const ALL = [QUIET, BUSY, HIGH, OVERRIDDEN, NAMED];
const OVERRIDE_URL = `${PLAYERS}/${QUIET}/level-override`;

beforeAll(async () => {
  app = await startApi(db.url);
  operator = await login(app, DEMO_OPERATOR);
  viewer = await login(app, DEMO_VIEWER);
  for (const playerId of [QUIET, BUSY, HIGH, OVERRIDDEN]) await createPlayer(db.pool, playerId);
  await createPlayer(db.pool, NAMED);
  await db.pool.query("UPDATE players SET display_name = 'Ana 100% Sharp' WHERE player_id = $1", [
    NAMED,
  ]);
  await setPlayerLevel(db.pool, HIGH, 'HIGH');
  await setPlayerLevel(db.pool, OVERRIDDEN, 'MEDIUM', true);
  // BUSY: three accepted bets (one left open) and one rejected above the max stake.
  for (const stake of ['10.00', '12.00', '15.00']) {
    const answer = await postWallet(app, 'reserve', reserveRequest({ playerId: BUSY, stake }));
    expect(ReserveResponseSchema.parse(answer.body).decision).toBe('ACCEPTED');
  }
  const rejected = await postWallet(
    app,
    'reserve',
    reserveRequest({ playerId: BUSY, stake: '600.00', selections: [selection('E-9')] }),
  );
  expect(ReserveResponseSchema.parse(rejected.body).reasonCodes).toContain('STAKE_ABOVE_MAX');
}, 60_000);

afterAll(async () => {
  await app.close();
});

async function list(
  query = '',
): Promise<{ items: PlayerRiskSummary[]; nextCursor: string | null }> {
  const answer = await call(app, 'GET', `${PLAYERS}${query}`, { cookie: viewer });
  expect(answer.status).toBe(200);
  const page = PageSchema.parse(answer.body);
  return { items: page.items, nextCursor: page.nextCursor ?? null };
}

const idsOf = (items: readonly PlayerRiskSummary[]): string[] => items.map((item) => item.playerId);

describe('GET /v1/backoffice/players', () => {
  it('lists every player with the contract summary, riskiest first', async () => {
    const { items, nextCursor } = await list();
    expect(new Set(idsOf(items))).toEqual(new Set(ALL));
    expect(nextCursor).toBeNull();
    const busy = items.find((item) => item.playerId === BUSY);
    expect(busy).toMatchObject({
      displayName: BUSY,
      isRisky: false,
      level: 'LOW',
      isLevelOverridden: false,
      requestsAnalysed: 4,
      acceptedCount: 3,
      rejectedCount: 1,
      balance: {
        playerId: BUSY,
        currency: 'USD',
        total: '100.00',
        held: '37.00',
        available: '63.00',
      },
      openExposure: '37.00',
    });
    expect(busy?.lastActivityAt).toEqual(expect.any(String));
    expect(items.find((item) => item.playerId === QUIET)).toMatchObject({
      score: 0,
      requestsAnalysed: 0,
      lastActivityAt: null,
      topSignals: [],
    });
  });

  it('isRisky and level use the effective level (override first)', async () => {
    expect(idsOf((await list('?isRisky=true')).items).sort()).toEqual([HIGH, OVERRIDDEN].sort());
    expect(idsOf((await list('?isRisky=false')).items).sort()).toEqual([QUIET, BUSY, NAMED].sort());
    expect(idsOf((await list('?level=HIGH')).items)).toEqual([HIGH]);
    const overridden = (await list('?level=MEDIUM')).items;
    expect(overridden).toMatchObject([
      { playerId: OVERRIDDEN, level: 'MEDIUM', isRisky: true, isLevelOverridden: true },
    ]);
  });
});

describe('GET /v1/backoffice/players search, sort and paging', () => {
  it('searches id and display name, with LIKE wildcards taken literally', async () => {
    expect(idsOf((await list('?search=BUSY')).items)).toEqual([BUSY]);
    expect(idsOf((await list('?search=ana')).items)).toEqual([NAMED]);
    expect(idsOf((await list(`?search=${encodeURIComponent('100%')}`)).items)).toEqual([NAMED]);
    expect(idsOf((await list(`?search=${encodeURIComponent('%')}`)).items)).toEqual([NAMED]);
    expect(idsOf((await list('?search=_')).items)).toEqual([]);
  });

  it('sorts by requests and exposure, descending', async () => {
    expect(idsOf((await list('?sort=requests')).items)[0]).toBe(BUSY);
    expect(idsOf((await list('?sort=exposure')).items)[0]).toBe(BUSY);
    expect(idsOf((await list('?sort=lastActivity')).items)[0]).toBe(BUSY);
  });

  it('pages with a cursor without gaps or duplicates', async () => {
    const seen: string[] = [];
    let query = '?limit=2&sort=requests';
    for (let page = 0; page < 5; page += 1) {
      const { items, nextCursor } = await list(query);
      seen.push(...idsOf(items));
      if (nextCursor === null) break;
      query = `?limit=2&sort=requests&cursor=${encodeURIComponent(nextCursor)}`;
    }
    expect(seen.sort()).toEqual([...ALL].sort());
  });
});

describe('GET /v1/backoffice/players validation', () => {
  it('answers 400 for unknown sorts, levels, parameters and cursors', async () => {
    for (const query of [
      '?sort=balance',
      '?level=EXTREME',
      '?isRisky=maybe',
      '?limit=500',
      '?cursor=garbage',
      '?player=1',
    ]) {
      expectError(
        await call(app, 'GET', `${PLAYERS}${query}`, { cookie: viewer }),
        400,
        'VALIDATION_FAILED',
      );
    }
  });
});

describe('GET /v1/backoffice/players/{playerId}', () => {
  it('details signals, effective limits, history and recent decisions', async () => {
    const answer = await call(app, 'GET', `${PLAYERS}/${BUSY}`, { cookie: viewer });
    expect(answer.status).toBe(200);
    const detail = PlayerRiskDetailSchema.strict().parse(answer.body);
    expect(detail).toMatchObject({ playerId: BUSY, level: 'LOW', override: null });
    expect(detail.effectiveLimits).toMatchObject({
      STAKE_ABOVE_MAX: '500.00',
      PAYOUT_ABOVE_MAX: '50000.00',
      VELOCITY_LIMIT: '20',
    });
    expect(detail.recentDecisions).toHaveLength(4);
    expect(detail.recentDecisions[0]).toMatchObject({ decision: 'REJECTED', stake: '600.00' });
    expect(detail.recentDecisions.slice(1).map((decision) => decision.betState)).toEqual([
      'RESERVED',
      'RESERVED',
      'RESERVED',
    ]);
  });

  it('scales the effective limits by the effective level and shows the override', async () => {
    const detail = PlayerRiskDetailSchema.parse(
      (await call(app, 'GET', `${PLAYERS}/${OVERRIDDEN}`, { cookie: viewer })).body,
    );
    expect(detail.effectiveLimits.STAKE_ABOVE_MAX).toBe('250.00');
    expect(detail.override).toMatchObject({ level: 'MEDIUM', reason: 'test', setBy: 'test' });
    expect(detail.isLevelOverridden).toBe(true);
  });

  it('answers 404 for an unknown or malformed player id', async () => {
    expectError(await call(app, 'GET', `${PLAYERS}/nobody`, { cookie: viewer }), 404, 'NOT_FOUND');
    expectError(
      await call(app, 'GET', `${PLAYERS}/bad%20id`, { cookie: viewer }),
      404,
      'NOT_FOUND',
    );
  });
});

describe('PUT /v1/backoffice/players/{playerId}/level-override (spec 002 CA-8)', () => {
  it('sets the level, audits the operator, and the next bet runs at that level', async () => {
    const answer = await call(app, 'PUT', OVERRIDE_URL, {
      cookie: operator,
      body: { level: 'HIGH', reason: 'Linked to a known syndicate' },
    });
    expect(answer.status).toBe(200);
    const detail = PlayerRiskDetailSchema.strict().parse(answer.body);
    expect(detail).toMatchObject({
      playerId: QUIET,
      level: 'HIGH',
      isRisky: true,
      isLevelOverridden: true,
      override: { level: 'HIGH', reason: 'Linked to a known syndicate', setBy: 'operator' },
    });
    expect(detail.effectiveLimits.STAKE_ABOVE_MAX).toBe('100.00');
    expect(detail.levelHistory[0]).toMatchObject({ level: 'HIGH' });

    const { rows } = await db.pool.query<{ kind: string; actor: string; reason: string }>(
      'SELECT kind, actor, reason FROM rule_audit WHERE player_id = $1',
      [QUIET],
    );
    expect(rows).toEqual([
      { kind: 'LEVEL_OVERRIDE_SET', actor: 'operator', reason: 'Linked to a known syndicate' },
    ]);

    const bet = await postWallet(app, 'reserve', reserveRequest({ playerId: QUIET }));
    expect(ReserveResponseSchema.parse(bet.body).riskLevel).toBe('HIGH');
  });
});

describe('PUT /v1/backoffice/players/{playerId}/level-override: clear and refusals', () => {
  it('clears the override with level null', async () => {
    const answer = await call(app, 'PUT', OVERRIDE_URL, {
      cookie: operator,
      body: { level: null, reason: 'Review closed, no link found' },
    });
    expect(answer.status).toBe(200);
    expect(PlayerRiskDetailSchema.parse(answer.body)).toMatchObject({
      level: 'LOW',
      isLevelOverridden: false,
      override: null,
    });
  });

  it('answers 400 for a short or blank reason and an unknown level', async () => {
    for (const body of [
      { level: 'HIGH', reason: 'abc' },
      { level: 'HIGH', reason: '        ' },
      { level: 'SEVERE', reason: 'Valid reason text' },
      { level: 'HIGH' },
    ]) {
      expectError(
        await call(app, 'PUT', OVERRIDE_URL, { cookie: operator, body }),
        400,
        'VALIDATION_FAILED',
      );
    }
  });

  it('answers 404 for an unknown player', async () => {
    const answer = await call(app, 'PUT', `${PLAYERS}/nobody/level-override`, {
      cookie: operator,
      body: { level: 'HIGH', reason: 'Valid reason text' },
    });
    expectError(answer, 404, 'NOT_FOUND');
  });
});
