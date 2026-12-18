import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadAppConfig } from '../src/config/app-config';
import { DATABASE_PROBE, type DatabaseProbe } from '../src/database/database.service';
import { HealthModule } from '../src/health/health.module';

let isDatabaseUp = true;
const fakeDatabase: DatabaseProbe = { isReachable: () => Promise.resolve(isDatabaseUp) };

let app: NestFastifyApplication;

beforeEach(async () => {
  isDatabaseUp = true;
  const moduleRef = await Test.createTestingModule({ imports: [HealthModule] })
    .useMocker((token) => (token === DATABASE_PROBE ? fakeDatabase : undefined))
    .compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterEach(async () => {
  await app.close();
});

describe('GET /health', () => {
  it('answers ok even when the database is down', async () => {
    isDatabaseUp = false;
    const response = await app.inject({ method: 'GET', url: '/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'ok' });
  });

  it('shows the commit this build was deployed from (T54), or unknown outside a deploy', async () => {
    const body = (await app.inject({ method: 'GET', url: '/health' })).json<{ commit: string }>();
    expect(body.commit).toBe(process.env['GANNAR_COMMIT'] ?? 'unknown');
    expect(body.commit).not.toBe('');
  });
});

describe('GET /health with a deployed commit', () => {
  it('reports it', async () => {
    process.env['GANNAR_COMMIT'] = 'abc1234';
    try {
      const response = await app.inject({ method: 'GET', url: '/health' });
      expect(response.json()).toEqual({ status: 'ok', commit: 'abc1234' });
    } finally {
      delete process.env['GANNAR_COMMIT'];
    }
  });
});

describe('GET /ready', () => {
  it('answers ready when the database is reachable', async () => {
    const response = await app.inject({ method: 'GET', url: '/ready' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ready' });
  });

  it('answers 503 when the database is unreachable', async () => {
    isDatabaseUp = false;
    const response = await app.inject({ method: 'GET', url: '/ready' });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      status: 'unavailable',
      reason: 'DATABASE_UNREACHABLE',
    });
  });
});

describe('loadAppConfig', () => {
  it('applies defaults and parses numbers', () => {
    const config = loadAppConfig({ DATABASE_URL: 'postgres://x', PORT: '8080' });
    expect(config).toMatchObject({
      port: 8080,
      host: '0.0.0.0',
      logLevel: 'info',
      databasePoolMax: 20,
    });
  });

  it('fails fast listing every invalid variable', () => {
    expect(() => loadAppConfig({ PORT: 'abc' })).toThrow(/DATABASE_URL.*PORT|PORT.*DATABASE_URL/);
  });
});
