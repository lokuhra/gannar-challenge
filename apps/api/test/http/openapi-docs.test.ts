import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OpenApiModule } from '../../src/openapi/openapi.module';

let app: NestFastifyApplication;

beforeEach(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [OpenApiModule],
  }).compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterEach(async () => {
  await app.close();
});

describe('GET /openapi.yaml', () => {
  it('serves the frozen provider contract without a key (CA-13)', async () => {
    const response = await app.inject({ method: 'GET', url: '/openapi.yaml' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toMatch(/yaml|text\/plain/);
    expect(response.body).toContain('openapi: 3.1.0');
    expect(response.body).toContain('/v1/wallet/reserve');
    expect(response.body).toContain('operationId: reserve');
  });
});

describe('Swagger UI at /docs', () => {
  it('serves the interactive UI without a key (CA-13)', async () => {
    const response = await app.inject({ method: 'GET', url: '/docs' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toMatch(/html/);
    expect(response.body).toContain('swagger-ui');
  });

  it('ships the UI assets itself, with no third-party CDN', async () => {
    const response = await app.inject({ method: 'GET', url: '/docs/static/swagger-ui-bundle.js' });
    expect(response.statusCode).toBe(200);
  });

  it('feeds the UI the frozen contract, with requests sent to the host that serves it', async () => {
    const response = await app.inject({ method: 'GET', url: '/docs/json' });
    expect(response.statusCode).toBe(200);
    const spec = response.json<{ servers: { url: string }[]; paths: Record<string, unknown> }>();
    expect(spec.servers).toEqual([{ url: '/' }]);
    for (const operation of ['reserve', 'debit', 'settle', 'cancel']) {
      expect(spec.paths).toHaveProperty(`/v1/wallet/${operation}`);
    }
  });
});
