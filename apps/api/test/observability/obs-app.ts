import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { APP_CONFIG, loadAppConfig } from '../../src/config/app-config';
import { configureApp, createFastifyAdapter } from '../../src/create-app';
import {
  DECISION_LOG,
  type DecisionLog,
  type DecisionLogLine,
} from '../../src/observability/decision-log';

export const PROVIDER_KEY = 'test-provider-key-0123456789abcdef';

/** Decision log that keeps the lines in memory so a test can read what would be logged. */
export class CapturedDecisionLog implements DecisionLog {
  readonly lines: DecisionLogLine[] = [];

  record(line: DecisionLogLine): void {
    this.lines.push(line);
  }
}

export interface ObsAppOptions {
  /** Extra environment variables on top of the test defaults. */
  readonly env?: Record<string, string>;
  readonly decisionLog?: DecisionLog;
}

/** A full API instance (Nest + Fastify) on `databaseUrl` with the production HTTP setup. */
export async function startObsApp(
  databaseUrl: string,
  options: ObsAppOptions = {},
): Promise<NestFastifyApplication> {
  const config = loadAppConfig({
    DATABASE_URL: databaseUrl,
    LOG_LEVEL: 'silent',
    PROVIDER_API_KEY: PROVIDER_KEY,
    ...options.env,
  });
  let builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(APP_CONFIG)
    .useValue(config);
  if (options.decisionLog)
    builder = builder.overrideProvider(DECISION_LOG).useValue(options.decisionLog);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(
    createFastifyAdapter(config),
    { logger: false },
  );
  configureApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}

/** POST /v1/wallet/<path> with the provider key; extra headers on top. */
export function postWalletRaw(
  app: NestFastifyApplication,
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): ReturnType<NestFastifyApplication['inject']> {
  return app.inject({
    method: 'POST',
    url: `/v1/wallet/${path}`,
    headers: { 'content-type': 'application/json', 'x-provider-key': PROVIDER_KEY, ...headers },
    payload: JSON.stringify(body),
  });
}
