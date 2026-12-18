import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { APP_CONFIG, loadAppConfig, type AppConfig } from './config/app-config';
import { DatabaseService } from './database/database.service';
import { ApiExceptionFilter } from './http/api-exception.filter';
import { MetricsService } from './observability/metrics.service';

/** Largest accepted request body: a reserve with 50 selections is far below it (conventions/05). */
const BODY_LIMIT_BYTES = 64 * 1024;
/**
 * Routes whose contract body is larger (D910): creating the maximum of 1,000 demo players is about
 * 600 KiB with the longest escaped names. Every other route, the provider ones included, keeps the
 * tight default.
 */
const ROUTE_BODY_LIMITS: ReadonlyMap<string, number> = new Map([
  ['POST /v1/demo/players', 1024 * 1024],
]);
/** Probes and the scrape are never shed: the balancer and Prometheus must see an overloaded replica. */
const UNSHED_PATHS: ReadonlySet<string> = new Set(['/health', '/ready', '/metrics']);
const REQUEST_ID_HEADER = 'x-request-id';
/** Contract RequestId: at most 64 characters; restricted to a safe charset for logs. */
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,64}$/;

function requestIdOf(header: string | string[] | undefined): string {
  return typeof header === 'string' && REQUEST_ID_PATTERN.test(header) ? header : randomUUID();
}

/** Fastify adapter with the body limit and the correlation id taken from `X-Request-Id`. */
export function createFastifyAdapter(
  config: Pick<AppConfig, 'trustedProxies'> = { trustedProxies: [] },
): FastifyAdapter {
  return new FastifyAdapter({
    bodyLimit: BODY_LIMIT_BYTES,
    // `request.ip` follows X-Forwarded-For only when the peer is one of these proxies (D112).
    trustProxy: config.trustedProxies.length > 0 ? [...config.trustedProxies] : false,
    genReqId: (request: IncomingMessage) => requestIdOf(request.headers[REQUEST_ID_HEADER]),
  });
}

/**
 * Cross-cutting HTTP setup shared by `main` and the tests; call before `init`/`listen`. Nest routes
 * Fastify's own errors (malformed JSON, body too large) through the same global filter.
 */
export function configureApp(app: NestFastifyApplication): void {
  const fastify = app.getHttpAdapter().getInstance();
  const metrics = app.get(MetricsService);
  const { pool } = app.get(DatabaseService);
  const { loadShedQueue } = app.get<AppConfig>(APP_CONFIG);
  fastify.addHook('onRoute', (route) => {
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    for (const method of methods) {
      const limit = ROUTE_BODY_LIMITS.get(`${method} ${route.url}`);
      if (limit !== undefined) route.bodyLimit = limit;
    }
  });
  fastify.addHook('onRequest', (request, reply, done) => {
    metrics.requestStarted();
    reply.raw.once('close', () => {
      metrics.requestFinished();
    });
    const path = request.url.split('?')[0] ?? '';
    if (pool.waitingCount > loadShedQueue && !UNSHED_PATHS.has(path)) {
      metrics.recordShed();
      void reply.code(503).header('retry-after', '1').send({
        code: 'OVERLOADED',
        message: 'Server overloaded, retry shortly',
        requestId: request.id,
      });
      return;
    }
    done();
  });
  fastify.addHook('onResponse', (request, reply, done) => {
    metrics.recordHttp(
      request.method,
      request.routeOptions.url ?? 'unmatched',
      reply.statusCode,
      reply.elapsedTime / 1000,
    );
    done();
  });
  fastify.addHook('onSend', (request, reply, payload, done) => {
    void reply.header(REQUEST_ID_HEADER, request.id);
    done(null, payload);
  });
  app.useGlobalFilters(new ApiExceptionFilter());
}

/** Builds the Nest application on the Fastify adapter. */
export async function createApp(): Promise<NestFastifyApplication> {
  const config = loadAppConfig(process.env);
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    createFastifyAdapter(config),
    { bufferLogs: true },
  );
  app.useLogger(app.get(Logger));
  configureApp(app);
  return app;
}
