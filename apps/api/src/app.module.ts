import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { BackofficeModule } from './backoffice/backoffice.module';
import { APP_CONFIG, type AppConfig } from './config/app-config';
import { ConfigModule } from './config/config.module';
import { DemoModule } from './demo/demo.module';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './health/health.module';
import { ObservabilityModule } from './observability/observability.module';
import { ReconciliationModule } from './reconciliation/reconciliation.module';
import { WalletModule } from './wallet/wallet.module';

@Module({
  imports: [
    ConfigModule,
    LoggerModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => ({
        pinoHttp: {
          level: config.logLevel,
          // Probes would drown the decision logs (conventions/06).
          autoLogging: {
            ignore: (request) => request.url === '/health' || request.url === '/ready',
          },
          redact: [
            'req.headers["x-provider-key"]',
            'req.headers.authorization',
            'req.headers.cookie',
            'res.headers["set-cookie"]',
          ],
        },
      }),
    }),
    DatabaseModule,
    ObservabilityModule,
    HealthModule,
    WalletModule,
    DemoModule,
    ReconciliationModule,
    BackofficeModule,
  ],
})
export class AppModule {}
