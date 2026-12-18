import { Module } from '@nestjs/common';
import { BackofficeDatabaseService } from '../database/database.service';
import { ReconciliationService } from './reconciliation.service';

/**
 * Ledger versus wallet invariant check (spec 003 CA-11). Its HTTP route lives in the back office
 * (`GET /v1/backoffice/reconciliation`, behind the operator session since T12).
 */
@Module({
  providers: [
    {
      provide: ReconciliationService,
      inject: [BackofficeDatabaseService],
      useFactory: (database: BackofficeDatabaseService) => new ReconciliationService(database.pool),
    },
  ],
  exports: [ReconciliationService],
})
export class ReconciliationModule {}
