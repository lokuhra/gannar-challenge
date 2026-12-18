import { Module } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { RULE_SET_SOURCE } from '../wallet/rule-set.source';
import { RuleSetCache } from './rule-set.cache';
import { RulesRepository } from './rules.repository';
import { RulesService } from './rules.service';

/**
 * Runtime rule sets (spec 002 "Runtime editing"): the per-replica cache the reserve path reads,
 * and the publish/read service the back office (T12) exposes behind the operator session.
 */
@Module({
  providers: [
    {
      provide: RuleSetCache,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => new RuleSetCache(database.pool),
    },
    { provide: RULE_SET_SOURCE, useExisting: RuleSetCache },
    {
      provide: RulesRepository,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => new RulesRepository(database.pool),
    },
    {
      provide: RulesService,
      inject: [RulesRepository, RuleSetCache],
      useFactory: (repository: RulesRepository, cache: RuleSetCache) =>
        new RulesService(repository, cache),
    },
  ],
  exports: [RULE_SET_SOURCE, RuleSetCache, RulesService],
})
export class RulesModule {}
