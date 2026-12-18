import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { ErrorSchema } from 'contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module';
import { APP_CONFIG, loadAppConfig } from '../../src/config/app-config';
import { configureApp, createFastifyAdapter } from '../../src/create-app';
import { reserveRequest } from '../wallet/reserve-helpers';

// T15a: with the database unreachable (nothing listens on the URL's port) every provider operation
// answers 503 with Retry-After, never 500, so providers retry instead of treating it as a bug.
const PROVIDER_KEY = 'test-provider-key-0123456789abcdef';
let app: NestFastifyApplication;

beforeAll(async () => {
  const config = loadAppConfig({
    DATABASE_URL: 'postgres://nobody:nobody@127.0.0.1:1/none',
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

const OPERATIONS: readonly (readonly [string, unknown])[] = [
  ['/v1/wallet/reserve', reserveRequest({ playerId: 'down-1' })],
  ['/v1/wallet/debit', { reserveId: 'r-1', playerId: 'down-1', amount: '1.00' }],
  ['/v1/wallet/settle', { reserveId: 'r-1', playerId: 'down-1', result: 'WON', payout: '2.00' }],
  ['/v1/wallet/cancel', { reserveId: 'r-1', playerId: 'down-1' }],
];

describe('T15a: database unreachable', () => {
  it.each(OPERATIONS)('%s answers 503 with Retry-After, not 500', async (url, body) => {
    const response = await app.inject({
      method: 'POST',
      url,
      headers: { 'content-type': 'application/json', 'x-provider-key': PROVIDER_KEY },
      payload: JSON.stringify(body),
    });
    expect(response.statusCode, response.body).toBe(503);
    expect(response.headers['retry-after']).toBeDefined();
    expect(ErrorSchema.parse(response.json()).code).toBe('OVERLOADED');
  });
});
