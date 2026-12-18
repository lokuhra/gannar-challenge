import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import {
  BalanceSchema,
  DemoMatchResultsSchema,
  DemoBetSchema,
  DemoMatchSchema,
  DemoPlayerSchema,
  DemoMatchListSchema,
  ErrorSchema,
  MARKET_DEFS,
} from 'contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module';
import { APP_CONFIG, loadAppConfig } from '../../src/config/app-config';
import { configureApp, createFastifyAdapter } from '../../src/create-app';
import { useTestDatabase } from '../db/test-database';
import { reserveRequest } from '../wallet/reserve-helpers';
import { useReconciliation } from '../wallet/reconciliation-helper';

const db = useTestDatabase();
useReconciliation(db);
const KEY = 'test-provider-key-0123456789abcdef';
let app: NestFastifyApplication;

beforeAll(async () => {
  const config = loadAppConfig({
    DATABASE_URL: db.url,
    LOG_LEVEL: 'silent',
    PROVIDER_API_KEY: KEY,
  });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(APP_CONFIG)
    .useValue(config)
    .compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(createFastifyAdapter(), {
    logger: false,
  });
  configureApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
}, 60_000);

afterAll(async () => {
  await app.close();
});

async function call(
  method: 'GET' | 'POST',
  url: string,
  body?: unknown,
  key: string | null = KEY,
): Promise<{ status: number; body: unknown }> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (key !== null) headers['x-provider-key'] = key;
  const response = await app.inject({
    method,
    url,
    headers,
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return { status: response.statusCode, body: response.json() };
}

const player = (id: string, balance = '100.00', extra: object = {}): object => ({
  playerId: id,
  displayName: `Player ${id}`,
  openingBalance: balance,
  currency: 'USD',
  ...extra,
});

describe('T08 GET /v1/demo/match', () => {
  it('requires the provider key', async () => {
    const response = await call('GET', '/v1/demo/match', undefined, null);
    expect(response.status).toBe(401);
    expect(ErrorSchema.parse(response.body).code).toBe('UNAUTHORIZED');
  });

  it('returns a new valid match per call', async () => {
    const first = DemoMatchSchema.parse((await call('GET', '/v1/demo/match')).body);
    const second = DemoMatchSchema.parse((await call('GET', '/v1/demo/match')).body);
    expect(first.matchId).not.toBe(second.matchId);
    expect(first.markets.length).toBeLessThanOrEqual(MARKET_DEFS.length);
    expect(first.markets.length).toBeGreaterThan(MARKET_DEFS.length / 2);
  });

  it('returns the same markets for the same matchId', async () => {
    const first = DemoMatchSchema.parse((await call('GET', '/v1/demo/match?matchId=E-55')).body);
    const second = DemoMatchSchema.parse((await call('GET', '/v1/demo/match?matchId=E-55')).body);
    expect(first.matchId).toBe('E-55');
    expect(second.markets).toEqual(first.markets);
    expect(second.homeTeam).toBe(first.homeTeam);
  });

  it('rejects a malformed matchId with 400', async () => {
    const response = await call('GET', '/v1/demo/match?matchId=bad%20id!');
    expect(response.status).toBe(400);
    expect(ErrorSchema.parse(response.body).code).toBe('VALIDATION_FAILED');
  });
});

describe('T47 GET /v1/demo/matches', () => {
  it('requires the provider key', async () => {
    expect((await call('GET', '/v1/demo/matches', undefined, null)).status).toBe(401);
  });

  it('lists the seeded catalogue, each match equal to GET match of its id', async () => {
    const response = await call('GET', '/v1/demo/matches');
    expect(response.status).toBe(200);
    const matches = DemoMatchListSchema.parse(response.body);
    expect(matches.length).toBeGreaterThanOrEqual(20);
    const first = matches[0];
    const single = DemoMatchSchema.parse(
      (await call('GET', `/v1/demo/match?matchId=${first?.matchId ?? ''}`)).body,
    );
    expect(single.markets).toEqual(first?.markets);
    expect(single.homeTeam).toBe(first?.homeTeam);
  });
});

describe('T08 POST /v1/demo/matches/{id}/results', () => {
  it('returns one outcome per selection, matching the match of that id', async () => {
    const match = DemoMatchSchema.parse((await call('GET', '/v1/demo/match?matchId=E-77')).body);
    const response = await call('POST', '/v1/demo/matches/E-77/results', {});
    expect(response.status).toBe(200);
    const results = DemoMatchResultsSchema.parse(response.body);
    expect(results.matchId).toBe('E-77');
    expect(results.outcomes.map((o) => `${o.market}|${String(o.selectionId)}`)).toEqual(
      match.markets.flatMap((m) => m.selections.map((s) => `${m.market}|${s.selectionId}`)),
    );
    expect(await call('POST', '/v1/demo/matches/E-77/results', {})).toEqual(response);
  });

  it('requires the provider key and a valid id', async () => {
    expect((await call('POST', '/v1/demo/matches/E-77/results', {}, null)).status).toBe(401);
    expect((await call('POST', '/v1/demo/matches/bad!id/results', {})).status).toBe(400);
  });
});

describe('T47a demo ids and the moment of a bet', () => {
  it('refuses invented ids of the demo namespace, in any case, before pricing them', async () => {
    for (const id of ['LM-99', 'lm-05', 'M-guard-1', 'LM-1']) {
      expect((await call('GET', `/v1/demo/match?matchId=${id}`)).status, id).toBe(400);
      expect((await call('POST', `/v1/demo/matches/${id}/results`, {})).status, id).toBe(400);
    }
    expect((await call('GET', '/v1/demo/match?matchId=LM-05')).status).toBe(200);
    expect((await call('GET', '/v1/demo/match?matchId=M-0123456789ab')).status).toBe(200);
  });

  it('results are those of the instance of the bet: another instance, other outcomes; the future is refused', async () => {
    const url = '/v1/demo/matches/LM-05/results';
    const now = Date.now();
    const a = await call('POST', url, { at: new Date(now).toISOString() });
    const b = await call('POST', url, { at: new Date(now - 90 * 60_000).toISOString() });
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.body).not.toEqual(b.body);
    expect((await call('POST', url, { at: new Date(now + 3_600_000).toISOString() })).status).toBe(
      400,
    );
    expect((await call('POST', url, { at: 'yesterday' })).status).toBe(400);
  });
});

describe('T08 demo players', () => {
  it('creates players with wallets, idempotently', async () => {
    const body = { players: [player('dp-1', '250.50', { profile: 'sharp' }), player('dp-2')] };
    const first = await call('POST', '/v1/demo/players', body);
    expect(first.status).toBe(201);
    const created = DemoPlayerSchema.array().parse(first.body);
    expect(created.map((p) => p.playerId)).toEqual(['dp-1', 'dp-2']);
    expect(created[0]).toMatchObject({
      profile: 'sharp',
      balance: { total: '250.50', held: '0.00', available: '250.50', currency: 'USD' },
    });
    expect(created[1]?.profile).toBe('casual');

    // Same ids again, with other values: nothing changes and nothing is duplicated.
    const again = await call('POST', '/v1/demo/players', {
      players: [player('dp-1', '999.00', { profile: 'bot' }), player('dp-2', '5.00')],
    });
    expect(again.status).toBe(201);
    expect(DemoPlayerSchema.array().parse(again.body)).toEqual(created);
    const { rows } = await db.pool.query("SELECT 1 FROM players WHERE player_id LIKE 'dp-%'");
    expect(rows).toHaveLength(2);
  });

  it('survives concurrent creation of the same player', async () => {
    const body = { players: [player('dp-race', '10.00')] };
    const responses = await Promise.all(
      Array.from({ length: 20 }, () => call('POST', '/v1/demo/players', body)),
    );
    for (const response of responses) expect(response.status).toBe(201);
    const { rows } = await db.pool.query(
      "SELECT balance::text FROM wallets WHERE player_id = 'dp-race'",
    );
    expect(rows).toEqual([{ balance: '1000' }]);
  });

  it('lists players with their wallets and reads one wallet', async () => {
    await call('POST', '/v1/demo/players', { players: [player('dp-list', '42.00')] });
    const list = DemoPlayerSchema.array().parse((await call('GET', '/v1/demo/players')).body);
    expect(list.find((p) => p.playerId === 'dp-list')?.balance.total).toBe('42.00');
    const wallet = await call('GET', '/v1/demo/players/dp-list/wallet');
    expect(wallet.status).toBe(200);
    expect(BalanceSchema.parse(wallet.body)).toMatchObject({ playerId: 'dp-list', total: '42.00' });
  });
});

describe('T08 demo players: errors', () => {
  it('returns 404 NOT_FOUND for an unknown wallet', async () => {
    const response = await call('GET', '/v1/demo/players/nobody/wallet');
    expect(response.status).toBe(404);
    expect(ErrorSchema.parse(response.body).code).toBe('NOT_FOUND');
  });

  it('rejects invalid bodies with 400 and requires the provider key', async () => {
    for (const body of [
      {},
      { players: [] },
      { players: [player('x', '1.5')] },
      { players: [{ ...player('x'), extra: 1 }] },
    ]) {
      const response = await call('POST', '/v1/demo/players', body);
      expect(response.status).toBe(400);
      expect(ErrorSchema.parse(response.body).code).toBe('VALIDATION_FAILED');
    }
    expect((await call('GET', '/v1/demo/players', undefined, null)).status).toBe(401);
    expect((await call('POST', '/v1/demo/players', { players: [player('x')] }, 'bad')).status).toBe(
      401,
    );
  });
});

describe('T41b GET /v1/demo/players/{playerId}/bets', () => {
  async function bet(playerId: string, stake: string, settle?: 'WON' | 'LOST'): Promise<string> {
    const request = reserveRequest({ playerId, stake, currency: 'USD' });
    expect((await call('POST', '/v1/wallet/reserve', request)).status).toBe(200);
    const debit = { reserveId: request.reserveId, playerId, amount: stake };
    expect((await call('POST', '/v1/wallet/debit', debit)).status).toBe(200);
    if (settle !== undefined) {
      const payout = settle === 'WON' ? request.potentialPayout : '0.00';
      const body = { reserveId: request.reserveId, playerId, result: settle, payout };
      expect((await call('POST', '/v1/wallet/settle', body)).status).toBe(200);
    }
    return request.reserveId;
  }

  it('lists the latest bets of that player only, newest first, with state and result', async () => {
    await call('POST', '/v1/demo/players', { players: [player('bets-a'), player('bets-b')] });
    const first = await bet('bets-a', '10.00', 'WON');
    const second = await bet('bets-a', '5.00');
    await bet('bets-b', '1.00');
    const response = await call('GET', '/v1/demo/players/bets-a/bets');
    expect(response.status).toBe(200);
    const bets = DemoBetSchema.array().parse(response.body);
    expect(bets.map((item) => item.reserveId)).toEqual([second, first]);
    expect(bets[0]).toMatchObject({
      state: 'DEBITED',
      stake: '5.00',
      settleResult: null,
      payout: null,
    });
    expect(bets[1]).toMatchObject({ state: 'SETTLED', settleResult: 'WON', payout: '20.00' });
    expect(bets[1]?.selections).toHaveLength(1);
  });

  it('honours limit, is empty without bets, 404 for an unknown player, needs the key', async () => {
    await call('POST', '/v1/demo/players', { players: [player('bets-c'), player('bets-d')] });
    await bet('bets-c', '2.00');
    await bet('bets-c', '3.00');
    expect(
      ((await call('GET', '/v1/demo/players/bets-c/bets?limit=1')).body as unknown[]).length,
    ).toBe(1);
    expect((await call('GET', '/v1/demo/players/bets-d/bets')).body).toEqual([]);
    expect((await call('GET', '/v1/demo/players/bets-c/bets?limit=99')).status).toBe(400);
    expect((await call('GET', '/v1/demo/players/nobody/bets')).status).toBe(404);
    expect((await call('GET', '/v1/demo/players/bets-c/bets', undefined, null)).status).toBe(401);
  });
});
