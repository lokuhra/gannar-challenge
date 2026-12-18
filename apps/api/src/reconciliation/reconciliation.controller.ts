import { Controller, Get, Inject } from '@nestjs/common';
import type { Reconciliation } from 'contracts';
import { ReconciliationService } from './reconciliation.service';

/**
 * Back office: ledger versus wallet invariant check (spec 003 CA-11, contract `getReconciliation`).
 * The operator session guard is added in T12; until then the route is open on the dev stack.
 */
@Controller('v1/backoffice')
export class ReconciliationController {
  constructor(
    @Inject(ReconciliationService) private readonly reconciliation: ReconciliationService,
  ) {}

  /** Only the contract counters: the violation detail stays server-side (logs, tests). */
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
}
