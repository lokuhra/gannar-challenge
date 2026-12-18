import { Module } from '@nestjs/common';
import { RiskModule } from '../risk/risk.module';
import { RulesModule } from '../rules/rules.module';
import { DatabaseService } from '../database/database.service';
import { ProviderKeyGuard } from '../wallet/provider-key.guard';
import { DemoResetJob } from './demo-reset.job';
import { DemoController } from './demo.controller';
import { DemoRepository } from './demo.repository';
import { DemoService } from './demo.service';

@Module({
  imports: [RulesModule, RiskModule],
  controllers: [DemoController],
  providers: [
    ProviderKeyGuard,
    DemoResetJob,
    {
      provide: DemoRepository,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => new DemoRepository(database.pool),
    },
    {
      provide: DemoService,
      inject: [DemoRepository],
      useFactory: (repository: DemoRepository) => new DemoService(repository),
    },
  ],
})
export class DemoModule {}
