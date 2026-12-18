import { Module } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { ReconciliationController } from './reconciliation.controller';
import { ReconciliationService } from './reconciliation.service';

@Module({
  controllers: [ReconciliationController],
  providers: [
    {
      provide: ReconciliationService,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => new ReconciliationService(database.pool),
    },
  ],
  exports: [ReconciliationService],
})
export class ReconciliationModule {}
