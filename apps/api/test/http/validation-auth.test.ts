import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { ErrorSchema, ReserveResponseSchema } from 'contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module';
import { APP_CONFIG, loadAppConfig } from '../../src/config/app-config';
import { configureApp, createFastifyAdapter } from '../../src/create-app';
import { createPlayer } from '../db/fixtures';
import { useTestDatabase } from '../db/test-database';
import { useReconciliation } from '../wallet/reconciliation-helper';
import { reserveRequest } from '../wallet/reserve-helpers';

// spec 003 CA-12: missing/invalid provider key returns 401, malformed bodies 400 with stable
// error codes (contract Error: code, message, requestId).
const db = useTestDatabase();
// spec 003 CA-11: the whole database reconciles after every test of this file.
useReconciliation(db);
const PROVIDER_KEY = 'test-provider-key-0123456789abcdef';
const URL = '/v1/wallet/reserve';
let app: NestFastifyApplication;

beforeAll(async () => {
  await createPlayer(db.pool, 'http-1', 10_000n);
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

interface PostOptions {
  readonly body: unknown;
  readonly key?: string | null;
  readonly rawBody?: string;
  readonly requestId?: string;
}

async function post(
  options: PostOptions,
): Promise<{ status: number; body: unknown; requestId: unknown }> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const key = options.key === undefined ? PROVIDER_KEY : options.key;
  if (key !== null) headers['x-provider-key'] = key;
  if (options.requestId !== undefined) headers['x-request-id'] = options.requestId;
  const response = await app.inject({
    method: 'POST',
    url: URL,
    headers,
    payload: options.rawBody ?? JSON.stringify(options.body),
  });
  return {
    status: response.statusCode,
    body: response.json(),
    requestId: response.headers['x-request-id'],
  };
}

describe('spec 003 CA-12: provider authentication', () => {
  it('returns 401 UNAUTHORIZED without X-Provider-Key', async () => {
    const response = await post({ body: reserveRequest({ playerId: 'http-1' }), key: null });
    expect(response.status).toBe(401);
    expect(ErrorSchema.parse(response.body)).toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('returns 401 for a wrong key of the same length and of another length', async () => {
    const sameLength = PROVIDER_KEY.replace(/.$/, 'x');
    for (const key of [sameLength, 'short', `${PROVIDER_KEY}-longer`, '']) {
      const response = await post({ body: reserveRequest({ playerId: 'http-1' }), key });
      expect(response.status, key).toBe(401);
      expect(ErrorSchema.parse(response.body).code).toBe('UNAUTHORIZED');
    }
  });

  it('rejected requests never reach the wallet (no decision written)', async () => {
    const request = reserveRequest({ playerId: 'http-1' });
    await post({ body: request, key: 'wrong' });
    const { rows } = await db.pool.query('SELECT 1 FROM decisions WHERE reserve_id = $1', [
      request.reserveId,
    ]);
    expect(rows).toHaveLength(0);
  });
});

describe('spec 003 CA-12: request validation', () => {
  it('returns 400 VALIDATION_FAILED for malformed JSON', async () => {
    const response = await post({ body: null, rawBody: '{"reserveId": ' });
    expect(response.status).toBe(400);
    expect(ErrorSchema.parse(response.body).code).toBe('VALIDATION_FAILED');
  });

  it('returns 400 VALIDATION_FAILED with the failing paths for a float stake and an unknown field', async () => {
    const request = { ...reserveRequest({ playerId: 'http-1' }), stake: 10.5, extra: true };
    const response = await post({ body: request });
    expect(response.status).toBe(400);
    const error = ErrorSchema.parse(response.body);
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.details?.map((detail) => detail.path)).toEqual(expect.arrayContaining(['stake']));
    expect(error.details?.length).toBeGreaterThanOrEqual(2);
  });

  it('returns 400 for a money string with three decimals and for an empty selection list', async () => {
    for (const body of [
      { ...reserveRequest({ playerId: 'http-1' }), stake: '10.001' },
      { ...reserveRequest({ playerId: 'http-1' }), selections: [] },
    ]) {
      const response = await post({ body });
      expect(response.status).toBe(400);
      expect(ErrorSchema.parse(response.body).code).toBe('VALIDATION_FAILED');
    }
  });

  it('echoes X-Request-Id in the header and in the error body', async () => {
    const response = await post({ body: { nope: 1 }, requestId: 'req-abc-123' });
    expect(response.requestId).toBe('req-abc-123');
    expect(ErrorSchema.parse(response.body).requestId).toBe('req-abc-123');
  });
});

describe('POST /v1/wallet/reserve', () => {
  it('returns 200 with a contract ReserveResponse for a valid request', async () => {
    const request = reserveRequest({ playerId: 'http-1' });
    const response = await post({ body: request });
    expect(response.status).toBe(200);
    expect(ReserveResponseSchema.parse(response.body)).toMatchObject({
      reserveId: request.reserveId,
      decision: 'ACCEPTED',
      idempotentReplay: false,
    });
    expect(typeof response.requestId).toBe('string');
  });

  it('returns 200 REJECTED (not an HTTP error) for a business rejection', async () => {
    const request = reserveRequest({ playerId: 'http-1', potentialPayout: '99.00' });
    const response = await post({ body: request });
    expect(response.status).toBe(200);
    expect(ReserveResponseSchema.parse(response.body)).toMatchObject({
      decision: 'REJECTED',
      reasonCodes: ['PAYOUT_MISMATCH'],
    });
  });

  it('returns 409 IDEMPOTENCY_CONFLICT for the same reserveId with another payload', async () => {
    const request = reserveRequest({ playerId: 'http-1', stake: '1.00' });
    expect((await post({ body: request })).status).toBe(200);
    const response = await post({ body: { ...request, stake: '2.00', potentialPayout: '4.00' } });
    expect(response.status).toBe(409);
    expect(ErrorSchema.parse(response.body).code).toBe('IDEMPOTENCY_CONFLICT');
  });
});

describe('configuration', () => {
  it('requires PROVIDER_API_KEY in production', () => {
    expect(() => loadAppConfig({ DATABASE_URL: 'postgres://x', NODE_ENV: 'production' })).toThrow(
      /PROVIDER_API_KEY/,
    );
  });
});
