import { Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { DemoPriceGuard } from '../demo/demo-price-guard';
import { DatabaseService } from '../database/database.service';
import { RESERVE_OBSERVER, type ReserveObserver } from '../observability/reserve-telemetry';
import { RiskModule } from '../risk/risk.module';
import { RulesModule } from '../rules/rules.module';
import { ExpiryJob } from './expiry.job';
import { ExpiryRepository } from './expiry.repository';
import { OperationsController } from './operations.controller';
import { OperationsRepository } from './operations.repository';
import { OperationsService } from './operations.service';
import { ProviderKeyGuard } from './provider-key.guard';
import { ReserveController } from './reserve.controller';
import { ReserveRepository } from './reserve.repository';
import { ReserveService, type ReserveExtras } from './reserve.service';
import { RISK_EVENTS, type RiskEvents } from './risk-events';
import { RULE_SET_SOURCE, type RuleSetSource } from './rule-set.source';

const RESERVE_EXTRAS = Symbol('RESERVE_EXTRAS');

@Module({
  imports: [RulesModule, RiskModule],
  controllers: [ReserveController, OperationsController],
  providers: [
    ProviderKeyGuard,
    {
      provide: ReserveRepository,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => new ReserveRepository(database.pool),
    },
    {
      provide: RESERVE_EXTRAS,
      inject: [RESERVE_OBSERVER, APP_CONFIG],
      useFactory: (observer: ReserveObserver, config: AppConfig): ReserveExtras => ({
        observer,
        prices: new DemoPriceGuard(() => new Date(), config.demoResultSecret),
      }),
    },
    {
      provide: ReserveService,
      inject: [ReserveRepository, RULE_SET_SOURCE, RISK_EVENTS, RESERVE_EXTRAS],
      useFactory: (
        repository: ReserveRepository,
        ruleSets: RuleSetSource,
        risk: RiskEvents,
        extras: ReserveExtras,
      ) => new ReserveService(repository, ruleSets, risk, extras),
    },
    {
      provide: OperationsRepository,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => new OperationsRepository(database.pool),
    },
    {
      provide: OperationsService,
      inject: [OperationsRepository, RISK_EVENTS],
      useFactory: (repository: OperationsRepository, risk: RiskEvents) =>
        new OperationsService(repository, risk),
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
