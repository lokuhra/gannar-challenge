import { Global, Module } from '@nestjs/common';
import { RulesModule } from '../rules/rules.module';
import { DECISION_LOG, PinoDecisionLog, type DecisionLog } from './decision-log';
import { MetricsController } from './metrics.controller';
import { MetricsService } from './metrics.service';
import { RESERVE_OBSERVER, ReserveTelemetry } from './reserve-telemetry';

/** Metrics, the decision log line and the reserve telemetry (T13, spec 005, conventions/06). */
@Global()
@Module({
  imports: [RulesModule],
  controllers: [MetricsController],
  providers: [
    MetricsService,
    { provide: DECISION_LOG, useFactory: () => new PinoDecisionLog() },
    {
      provide: RESERVE_OBSERVER,
      inject: [MetricsService, DECISION_LOG],
      useFactory: (metrics: MetricsService, log: DecisionLog) => new ReserveTelemetry(metrics, log),
    },
  ],
  exports: [MetricsService, DECISION_LOG, RESERVE_OBSERVER],
})
export class ObservabilityModule {}
