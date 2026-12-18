import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import {
  BalanceSchema,
  DemoMatchResultsSchema,
  DemoMatchSchema,
  DemoPlayerSchema,
  ErrorSchema,
} from 'contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module';
import { APP_CONFIG, loadAppConfig } from '../../src/config/app-config';
import { configureApp, createFastifyAdapter } from '../../src/create-app';
import { useTestDatabase } from '../db/test-database';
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
    expect(first.markets.length).toBe(5);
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
