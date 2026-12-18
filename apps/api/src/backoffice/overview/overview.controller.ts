import { Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import type { Overview, ParkedEvent, Reconciliation } from 'contracts';
import { z } from 'zod';
import { ReconciliationService } from '../../reconciliation/reconciliation.service';
import { AnyRole, SessionGuard } from '../auth/session.guard';
import { pageQueryShape, queryPipe, withCursor, type Page } from '../paging';
import { DeadLettersService } from './dead-letters.service';
import { OverviewService } from './overview.service';

const DeadLetterQuerySchema = z.strictObject(pageQueryShape);
type DeadLetterQuery = z.output<typeof DeadLetterQuerySchema>;

/** Contract operations `getOverview`, `getReconciliation`, `listDeadLetters` (both roles). */
@Controller('v1/backoffice')
@UseGuards(SessionGuard)
@AnyRole()
export class OverviewController {
  constructor(
    @Inject(OverviewService) private readonly overviews: OverviewService,
    @Inject(ReconciliationService) private readonly reconciliation: ReconciliationService,
    @Inject(DeadLettersService) private readonly deadLetters: DeadLettersService,
  ) {}

  @Get('overview')
  overview(): Promise<Overview> {
    return this.overviews.overview();
  }

  /** Ledger versus wallet check (spec 003 CA-11): the contract counters, never the violation detail. */
  @Get('reconciliation')
  async getReconciliation(): Promise<Reconciliation> {
    const report = await this.reconciliation.reconcile();
    return {
      status: report.status,
      checkedAt: report.checkedAt,
      walletsChecked: report.walletsChecked,
      mismatches: report.mismatches,
      negativeBalances: report.negativeBalances,
      exposureBreaches: report.exposureBreaches,
    };
  }

  @Get('dead-letters')
  listDeadLetters(
    @Query(queryPipe(DeadLetterQuerySchema)) query: DeadLetterQuery,
  ): Promise<Page<ParkedEvent>> {
    return withCursor(() => this.deadLetters.list(query));
  }
}
