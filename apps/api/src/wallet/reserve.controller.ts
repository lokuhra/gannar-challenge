import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ReserveRequestSchema, type ReserveRequest, type ReserveResponse } from 'contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ApiException } from '../http/api-exception';
import { ZodValidationPipe } from '../http/zod-validation.pipe';
import { ProviderKeyGuard } from './provider-key.guard';
import { ReserveService } from './reserve.service';

/** Provider operations (spec 003). Validate and delegate; no business logic here. */
@Controller('v1/wallet')
@UseGuards(ProviderKeyGuard)
export class ReserveController {
  constructor(@Inject(ReserveService) private readonly reserveService: ReserveService) {}

  /** Decide whether to accept a bet and hold the stake. 200 for ACCEPTED and REJECTED alike. */
  @Post('reserve')
  @HttpCode(HttpStatus.OK)
  async reserve(
    @Body(new ZodValidationPipe(ReserveRequestSchema)) request: ReserveRequest,
    @Req() httpRequest: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<ReserveResponse> {
    // Time since the request arrived: body parsing, authentication and validation.
    const outcome = await this.reserveService.reserve(request, reply.elapsedTime, httpRequest.id);
    if (outcome.kind === 'CONFLICT') {
      throw new ApiException(
        HttpStatus.CONFLICT,
        'IDEMPOTENCY_CONFLICT',
        'reserveId already used with a different payload',
      );
    }
    return outcome.response;
  }
}
