import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { APP_CONFIG, loadAppConfig } from '../../src/config/app-config';
import { configureApp, createFastifyAdapter } from '../../src/create-app';

export const PROVIDER_KEY = 'test-provider-key-0123456789abcdef';

/** Pool large enough for the 100-request storms to hit the database at the same time. */
const POOL_MAX = '60';

/**
 * A full API instance (Nest + Fastify + its own pg pool) on `databaseUrl`. Closing it and starting
 * another one on the same database is what "the service restarted" means in spec 003 CA-4: nothing
 * survives in memory, only what PostgreSQL committed.
 */
export async function startApi(
  databaseUrl: string,
  extraEnvironment: Record<string, string> = {},
): Promise<NestFastifyApplication> {
  const config = loadAppConfig({
    DATABASE_URL: databaseUrl,
    DB_POOL_MAX: POOL_MAX,
    LOG_LEVEL: 'silent',
    PROVIDER_API_KEY: PROVIDER_KEY,
    ...extraEnvironment,
  });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(APP_CONFIG)
    .useValue(config)
    .compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(createFastifyAdapter(), {
    logger: false,
  });
  configureApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}

export interface HttpAnswer {
  readonly status: number;
  readonly body: Record<string, unknown>;
}

/** POST /v1/wallet/<path> with the provider key. A string body is sent byte for byte. */
export async function postWallet(
  app: NestFastifyApplication,
  path: 'reserve' | 'debit' | 'settle' | 'cancel',
  body: unknown,
): Promise<HttpAnswer> {
  const response = await app.inject({
    method: 'POST',
    url: `/v1/wallet/${path}`,
    headers: { 'content-type': 'application/json', 'x-provider-key': PROVIDER_KEY },
    payload: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: response.statusCode, body: response.json<Record<string, unknown>>() };
}

/** The stored response without the replay flag, to compare a replay with the original. */
export function withoutReplayFlag(body: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...body };
  delete rest.idempotentReplay;
  return rest;
}
