import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { ErrorSchema, OperationResponseSchema, ParkedResponseSchema } from 'contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module';
import { APP_CONFIG, loadAppConfig } from '../../src/config/app-config';
import { configureApp, createFastifyAdapter } from '../../src/create-app';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { useReconciliation } from './reconciliation-helper';
import { nextReserveId, reserveRequest } from './reserve-helpers';

// spec 003 / contracts/openapi.yaml: HTTP shapes of debit, settle and cancel. 200 OperationResponse,
// 202 ParkedResponse, 409 INVALID_STATE / IDEMPOTENCY_CONFLICT, 422 PAYOUT_EXCEEDS_POTENTIAL, 400 for
// contract violations, 401 without the provider key (CA-9, CA-12).
const db = useTestDatabase();
// spec 003 CA-11: the whole database reconciles after every test of this file.
useReconciliation(db);
const PROVIDER_KEY = 'test-provider-key-0123456789abcdef';
const PLAYER = 'http-op';
let app: NestFastifyApplication;

beforeAll(async () => {
  await createPlayer(db.pool, PLAYER, 10_000n);
  const config = loadAppConfig({
    DATABASE_URL: db.url,
    LOG_LEVEL: 'silent',
    PROVIDER_API_KEY: PROVIDER_KEY,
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

async function post(
  path: string,
  body: unknown,
  key: string | null = PROVIDER_KEY,
): Promise<{ status: number; body: unknown }> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (key !== null) headers['x-provider-key'] = key;
  const response = await app.inject({
    method: 'POST',
    url: `/v1/wallet/${path}`,
    headers,
    payload: JSON.stringify(body),
  });
  return { status: response.statusCode, body: response.json() };
}

async function acceptedReserveId(): Promise<string> {
  const request = reserveRequest({ playerId: PLAYER });
  const response = await post('reserve', request);
  expect(response.body).toMatchObject({ decision: 'ACCEPTED' });
  return request.reserveId;
}

describe('spec 003: debit, settle and cancel over HTTP', () => {
  it('200 with a contract OperationResponse', async () => {
    const reserveId = await acceptedReserveId();
    const response = await post('debit', { reserveId, playerId: PLAYER, amount: '10.00' });
    expect(response.status).toBe(200);
    expect(OperationResponseSchema.parse(response.body)).toMatchObject({
      outcome: 'APPLIED',
      betState: 'DEBITED',
    });
  });

  it('202 with a contract ParkedResponse for a bet not reserved yet', async () => {
    const reserveId = nextReserveId('HTTP');
    const body = { reserveId, playerId: PLAYER, result: 'LOST', payout: '0.00' };
    const response = await post('settle', body);
    expect(response.status).toBe(202);
    expect(ParkedResponseSchema.parse(response.body)).toMatchObject({ status: 'PARKED' });
    expect((await post('settle', body)).status).toBe(202);
  });

  it('422 PAYOUT_EXCEEDS_POTENTIAL and 409 INVALID_STATE as contract errors', async () => {
    const reserveId = await acceptedReserveId();
    const tooMuch = await post('settle', {
      reserveId,
      playerId: PLAYER,
      result: 'WON',
      payout: '20.01',
    });
    expect(tooMuch.status).toBe(422);
    expect(ErrorSchema.parse(tooMuch.body)).toMatchObject({ code: 'PAYOUT_EXCEEDS_POTENTIAL' });
    expect((await post('cancel', { reserveId, playerId: PLAYER })).status).toBe(200);
    const late = await post('debit', { reserveId, playerId: PLAYER, amount: '10.00' });
    expect(late.status).toBe(409);
    expect(ErrorSchema.parse(late.body)).toMatchObject({ code: 'INVALID_STATE' });
  });

  it('409 IDEMPOTENCY_CONFLICT for the same key with another payload', async () => {
    const reserveId = await acceptedReserveId();
    expect((await post('cancel', { reserveId, playerId: PLAYER, reason: 'a' })).status).toBe(200);
    const conflict = await post('cancel', { reserveId, playerId: PLAYER, reason: 'b' });
    expect(conflict.status).toBe(409);
    expect(ErrorSchema.parse(conflict.body)).toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
  });

  it('400 for a LOST or VOID settle with a payout, 401 without the provider key', async () => {
    const reserveId = await acceptedReserveId();
    const body = { reserveId, playerId: PLAYER, result: 'LOST', payout: '5.00' };
    const invalid = await post('settle', body);
    expect(invalid.status).toBe(400);
    expect(ErrorSchema.parse(invalid.body)).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect((await post('settle', { ...body, payout: '0.00' }, null)).status).toBe(401);
  });
});
