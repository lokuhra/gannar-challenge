import { Controller, Get, HttpStatus, Inject, Param, Query, UseGuards } from '@nestjs/common';
import {
  DateTimeSchema,
  DecisionSchema,
  PlayerIdSchema,
  ReasonCodeSchema,
  ReserveIdSchema,
  type DecisionDetail,
  type DecisionSummary,
} from 'contracts';
import { z } from 'zod';
import { ApiException } from '../../http/api-exception';
import { AnyRole, SessionGuard } from '../auth/session.guard';
import { pageQueryShape, queryPipe, withCursor, type Page } from '../paging';
import { DecisionsService } from './decisions.service';

const DecisionQuerySchema = z.strictObject({
  ...pageQueryShape,
  playerId: PlayerIdSchema.optional(),
  reserveId: ReserveIdSchema.optional(),
  decision: DecisionSchema.optional(),
  reasonCode: ReasonCodeSchema.optional(),
  from: DateTimeSchema.optional(),
  to: DateTimeSchema.optional(),
});
type DecisionQuery = z.output<typeof DecisionQuerySchema>;

/** Contract operations `listDecisions` and `getDecision` (both roles). */
@Controller('v1/backoffice/decisions')
@UseGuards(SessionGuard)
@AnyRole()
export class DecisionsController {
  constructor(@Inject(DecisionsService) private readonly decisions: DecisionsService) {}

  @Get()
  list(
    @Query(queryPipe(DecisionQuerySchema)) query: DecisionQuery,
  ): Promise<Page<DecisionSummary>> {
    return withCursor(() => this.decisions.list(query));
  }

  @Get(':decisionId')
  async detail(@Param('decisionId') decisionId: string): Promise<DecisionDetail> {
    const detail = await this.decisions.detail(decisionId);
    if (!detail) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Decision not found');
    return detail;
  }
}
