import { Module } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { DatabaseRuleSetSource } from './database-rule-set.source';
import { ExpiryJob } from './expiry.job';
import { ExpiryRepository } from './expiry.repository';
import { OperationsController } from './operations.controller';
import { OperationsRepository } from './operations.repository';
import { OperationsService } from './operations.service';
import { ProviderKeyGuard } from './provider-key.guard';
import { ReserveController } from './reserve.controller';
import { ReserveRepository } from './reserve.repository';
import { ReserveService } from './reserve.service';
import { RULE_SET_SOURCE, type RuleSetSource } from './rule-set.source';

@Module({
  controllers: [ReserveController, OperationsController],
  providers: [
    ProviderKeyGuard,
    { provide: RULE_SET_SOURCE, useClass: DatabaseRuleSetSource },
    {
      provide: ReserveRepository,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => new ReserveRepository(database.pool),
    },
    {
      provide: ReserveService,
      inject: [ReserveRepository, RULE_SET_SOURCE],
      useFactory: (repository: ReserveRepository, ruleSets: RuleSetSource) =>
        new ReserveService(repository, ruleSets),
    },
    {
      provide: OperationsRepository,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => new OperationsRepository(database.pool),
    },
    {
      provide: OperationsService,
      inject: [OperationsRepository],
      useFactory: (repository: OperationsRepository) => new OperationsService(repository),
    },
    {
      provide: ExpiryRepository,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => new ExpiryRepository(database.pool),
    },
    ExpiryJob,
  ],
})
export class WalletModule {}
