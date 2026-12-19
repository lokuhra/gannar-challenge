import { HttpStatus } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ApiException } from '../../http/api-exception';
import type { AuthService } from '../auth/auth.service';
import type { AuthenticatedSession } from '../auth/session.guard';
import type { BackofficeStream, StreamClient } from './stream.service';

/** A client that buffers more than this is too slow for a live view and is disconnected. */
const MAX_BUFFERED_BYTES = 1024 * 1024;
/** Reconnect delay suggested to `EventSource`. */
const RETRY_MS = 2_000;

/** Opens one Server-Sent Events connection of the back-office stream and wires it to the hub. */
export class StreamOpener {
  constructor(
    private readonly stream: BackofficeStream,
    private readonly auth: AuthService,
  ) {}

  async open(
    session: AuthenticatedSession,
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    if (this.stream.isFull || this.stream.isFullFor(session.token)) {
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
      session: session.token,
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
