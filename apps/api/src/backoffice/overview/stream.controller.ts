import { Controller, Get, HttpStatus, Inject, Req, Res, UseGuards } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ApiException } from '../../http/api-exception';
import { AuthService } from '../auth/auth.service';
import {
  AnyRole,
  CurrentSession,
  SessionGuard,
  type AuthenticatedSession,
} from '../auth/session.guard';
import { BackofficeStream, type StreamClient } from './stream.service';

/** A client that buffers more than this is too slow for a live view and is disconnected. */
const MAX_BUFFERED_BYTES = 1024 * 1024;
/** Reconnect delay suggested to `EventSource`. */
const RETRY_MS = 2_000;

/** Contract operation `streamOverview` (both roles). */
@Controller('v1/backoffice')
@UseGuards(SessionGuard)
@AnyRole()
export class StreamController {
  constructor(
    @Inject(BackofficeStream) private readonly stream: BackofficeStream,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}

  /** Server-Sent Events: `overview` every second, `decision` per new decision (sampled). */
  @Get('stream')
  async openStream(
    @CurrentSession() session: AuthenticatedSession,
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    if (this.stream.isFull) {
      throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, 'OVERLOADED', 'Too many open streams');
    }
    reply.hijack();
    const raw = reply.raw;
    // Buffered by Node until the first event, which is written once the stream's start is fixed.
    raw.writeHead(HttpStatus.OK, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
      'x-request-id': request.id,
    });
    const client: StreamClient = {
      send: (event, data) => {
        raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        return raw.writableLength <= MAX_BUFFERED_BYTES;
      },
      close: () => {
        if (!raw.writableEnded) raw.end();
      },
      isAuthorized: async () => (await this.auth.authenticate(session.token)) !== undefined,
    };
    try {
      const unsubscribe = await this.stream.subscribe(client);
      raw.write(`retry: ${String(RETRY_MS)}\n\n`);
      // The client may have gone while the stream was starting.
      if (raw.destroyed) unsubscribe();
      else raw.on('close', unsubscribe);
    } catch {
      client.close();
    }
  }
}
