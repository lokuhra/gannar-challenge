import { Module } from '@nestjs/common';
import { BackofficeDatabaseService, DatabaseService } from '../database/database.service';
import { RulesModule } from '../rules/rules.module';
import { RISK_EVENTS } from '../wallet/risk-events';
import { RULE_SET_SOURCE, type RuleSetSource } from '../wallet/rule-set.source';
import { RISK_CLOCK, systemClock, type Clock } from './clock';
import { RiskOutboxJob } from './risk-outbox.job';
import { OverrideService } from './override.service';
import { BackofficeRiskRepository, RiskRepository } from './risk.repository';
import { RiskService } from './risk.service';

/**
 * Player risk engine (spec 002): signals, score and level recomputed after reserve and settle,
 * and the operator override the back office (T12) exposes behind the operator session.
 */
@Module({
  imports: [RulesModule],
  providers: [
    { provide: RISK_CLOCK, useValue: systemClock },
    {
      provide: RiskRepository,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => new RiskRepository(database.pool),
    },
    {
      provide: RiskService,
      inject: [RiskRepository, RULE_SET_SOURCE, RISK_CLOCK],
      useFactory: (repository: RiskRepository, ruleSets: RuleSetSource, clock: Clock) =>
        new RiskService(repository, ruleSets, clock),
    },
    { provide: RISK_EVENTS, useExisting: RiskService },
    RiskOutboxJob,
    {
      // Overrides are an operator action: their repository runs on the back-office pool (T66).
      provide: BackofficeRiskRepository,
      inject: [BackofficeDatabaseService],
      useFactory: (database: BackofficeDatabaseService) =>
        new BackofficeRiskRepository(database.pool),
    },
    {
      provide: OverrideService,
      inject: [BackofficeRiskRepository, RISK_CLOCK],
      useFactory: (repository: RiskRepository, clock: Clock) =>
        new OverrideService(repository, clock),
    },
  ],
  exports: [RISK_EVENTS, RiskService, OverrideService],
})
export class RiskModule {}
