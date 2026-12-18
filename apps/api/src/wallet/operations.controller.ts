import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  CancelRequestSchema,
  DebitRequestSchema,
  SettleRequestSchema,
  type CancelRequest,
  type DebitRequest,
  type OperationResponse,
  type ParkedResponse,
  type SettleRequest,
} from 'contracts';
import type { FastifyReply } from 'fastify';
import { ApiException } from '../http/api-exception';
import { ZodValidationPipe } from '../http/zod-validation.pipe';
import { MetricsService } from '../observability/metrics.service';
import type { OperationResult } from './operations.repository';
import { OperationsService } from './operations.service';
import { ProviderKeyGuard } from './provider-key.guard';

const ZERO_MONEY = '0.00';

/** Contract SettleRequest: LOST and VOID carry a 0.00 payout (contract violation otherwise). */
const SettleBodySchema = SettleRequestSchema.refine(
  (request) => request.result === 'WON' || request.payout === ZERO_MONEY,
  { path: ['payout'], error: 'must be 0.00 when result is LOST or VOID' },
);

type OperationBody = OperationResponse | ParkedResponse;

/** Maps an operation result to the HTTP answer: 200 / 202 body, or the contract Error. */
function answer(result: OperationResult, reply: FastifyReply): OperationBody {
  switch (result.kind) {
    case 'CONFLICT':
      throw new ApiException(
        HttpStatus.CONFLICT,
        'IDEMPOTENCY_CONFLICT',
        'reserveId already used for this operation with a different payload',
      );
    case 'REJECTED':
      throw new ApiException(result.status, result.code, result.message);
    case 'APPLIED':
    case 'PARKED':
    case 'REPLAY':
      void reply.code(result.status);
      return result.response;
    default: {
      const unexpected: never = result;
      throw new Error(`unexpected operation result ${JSON.stringify(unexpected)}`);
    }
  }
}

/** Debit, settle and cancel (spec 003). Validate and delegate; no business logic here. */
@Controller('v1/wallet')
@UseGuards(ProviderKeyGuard)
export class OperationsController {
  constructor(
    @Inject(OperationsService) private readonly operations: OperationsService,
    @Inject(MetricsService) private readonly metrics: MetricsService,
  ) {}

  private async run(
    operation: 'debit' | 'settle' | 'cancel',
    execute: () => Promise<OperationResult>,
    reply: FastifyReply,
  ): Promise<OperationBody> {
    const result = await execute();
    this.metrics.recordOperation(operation, result.kind);
    return answer(result, reply);
  }

  /** Confirm the charge of an accepted bet. 202 when the bet is not known yet (parked). */
  @Post('debit')
  @HttpCode(HttpStatus.OK)
  async debit(
    @Body(new ZodValidationPipe(DebitRequestSchema)) request: DebitRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<OperationBody> {
    return this.run('debit', () => this.operations.debit(request), reply);
  }

  /** Settle a bet; implicit debit when the charge was not confirmed yet. 422 above potential. */
  @Post('settle')
  @HttpCode(HttpStatus.OK)
  async settle(
    @Body(new ZodValidationPipe(SettleBodySchema)) request: SettleRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<OperationBody> {
    return this.run('settle', () => this.operations.settle(request), reply);
  }

  /** Void a bet. Before its reserve: tombstone (202) and the late reserve is rejected. */
  @Post('cancel')
  @HttpCode(HttpStatus.OK)
  async cancel(
    @Body(new ZodValidationPipe(CancelRequestSchema)) request: CancelRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<OperationBody> {
    return this.run('cancel', () => this.operations.cancel(request), reply);
  }
}
