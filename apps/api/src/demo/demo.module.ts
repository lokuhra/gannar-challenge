import { Module } from '@nestjs/common';
import { LoginRateLimiter } from '../backoffice/auth/login-rate-limiter';
import { RiskModule } from '../risk/risk.module';
import { RulesModule } from '../rules/rules.module';
import { DatabaseService } from '../database/database.service';
import { ProviderKeyGuard } from '../wallet/provider-key.guard';
import { DemoResetJob } from './demo-reset.job';
import { DemoController } from './demo.controller';
import { DemoRepository } from './demo.repository';
import { DemoService } from './demo.service';
import { PlayerAuthController } from './player-auth.controller';
import { PlayerAuthService } from './player-auth.service';

const PLAYER_LOGIN_SCOPE = 'player:';

@Module({
  imports: [RulesModule, RiskModule],
  controllers: [DemoController, PlayerAuthController],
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
    {
      provide: PlayerAuthService,
      inject: [DemoRepository, DatabaseService],
      useFactory: (repository: DemoRepository, database: DatabaseService) =>
        new PlayerAuthService(
          repository,
          new LoginRateLimiter(database.pool, undefined, PLAYER_LOGIN_SCOPE),
        ),
    },
  ],
})
export class DemoModule {}
