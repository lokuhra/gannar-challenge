import { Controller, Get, Inject, Req, Res, UseGuards } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  AnyRole,
  CurrentSession,
  SessionGuard,
  type AuthenticatedSession,
} from '../auth/session.guard';
import { StreamOpener } from './stream-opener';

/** Contract operation `streamOverview` (both roles). */
@Controller('v1/backoffice')
@UseGuards(SessionGuard)
@AnyRole()
export class StreamController {
  constructor(@Inject(StreamOpener) private readonly opener: StreamOpener) {}

  /** Server-Sent Events: `overview` every second, `decision` per new decision (sampled). */
  @Get('stream')
  openStream(
    @CurrentSession() session: AuthenticatedSession,
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    return this.opener.open(session, request, reply);
  }
}
