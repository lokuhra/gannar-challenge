import path from 'node:path';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { FastifyAdapter } from '@nestjs/platform-fastify';
import type { FastifyInstance } from 'fastify';
import { contractPath } from './contract-path';
import { OpenApiController } from './openapi.controller';

/**
 * Publishes the frozen contract: the file at `/openapi.yaml` and Swagger UI at `/docs`. The UI is
 * static mode over the same file, so it cannot drift from what the reviewers download. The plugin
 * routes are public by design and never touch money or player data.
 */
@Module({ controllers: [OpenApiController] })
export class OpenApiModule implements OnModuleInit {
  // Explicit token: the dev runner (tsx) emits no decorator metadata.
  constructor(
    @Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost<FastifyAdapter>,
  ) {}

  onModuleInit(): void {
    // Nest types its instance with its own generics; the plugins expect Fastify's default ones.
    const fastify = this.adapterHost.httpAdapter.getInstance<FastifyInstance>();
    const file = contractPath();
    // Queued, not awaited: awaiting here boots Fastify before Nest has set its body parsers and limits.
    void fastify.register(swagger, {
      mode: 'static',
      specification: {
        path: file,
        baseDir: path.dirname(file),
        // The contract names the local stack; "Try it out" must call the host that serves the page.
        postProcessor: (document) => ({ ...document, servers: [{ url: '/' }] }),
      },
    });
    void fastify.register(swaggerUi, { routePrefix: '/docs', staticCSP: true });
  }
}
