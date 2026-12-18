import { Module } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { DatabaseRuleSetSource } from './database-rule-set.source';
import { ProviderKeyGuard } from './provider-key.guard';
import { ReserveController } from './reserve.controller';
import { ReserveRepository } from './reserve.repository';
import { ReserveService } from './reserve.service';
import { RULE_SET_SOURCE, type RuleSetSource } from './rule-set.source';

@Module({
  controllers: [ReserveController],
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
  ],
})
export class WalletModule {}
