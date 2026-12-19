import { Module } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { BackofficeDatabaseService } from '../database/database.service';
import { ReconciliationModule } from '../reconciliation/reconciliation.module';
import { ReconciliationService } from '../reconciliation/reconciliation.service';
import { OverrideService } from '../risk/override.service';
import { RiskModule } from '../risk/risk.module';
import { RulesModule } from '../rules/rules.module';
import { RulesService } from '../rules/rules.service';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { LoginRateLimiter } from './auth/login-rate-limiter';
import { SessionGuard } from './auth/session.guard';
import { SessionRepository } from './auth/session.repository';
import { DecisionsController } from './decisions/decisions.controller';
import { DecisionsRepository } from './decisions/decisions.repository';
import { DecisionsService } from './decisions/decisions.service';
import { DeadLettersRepository } from './overview/dead-letters.repository';
import { DeadLettersService } from './overview/dead-letters.service';
import { OperationsController } from './operations/operations.controller';
import { OperationsRepository } from './operations/operations.repository';
import { OperationsService } from './operations/operations.service';
import { OverviewController } from './overview/overview.controller';
import { OverviewRepository } from './overview/overview.repository';
import { OverviewService } from './overview/overview.service';
import { StreamController } from './overview/stream.controller';
import { StreamOpener } from './overview/stream-opener';
import { BackofficeStream } from './overview/stream.service';
import { PlayersController } from './players/players.controller';
import { PlayersRepository } from './players/players.repository';
import { PlayersService } from './players/players.service';
import { RulesAdminService } from './rules/rules-admin.service';
import { RulesController } from './rules/rules.controller';

/** Every back-office repository runs on the back-office pool and role (T66, D144). */
const poolOf = (database: BackofficeDatabaseService): BackofficeDatabaseService['pool'] =>
  database.pool;

/**
 * Operator API of the back office (contract tag `backoffice`, spec 004): session login, roles
 * viewer/operator (deny by default), players, decisions, rules, override, overview, SSE stream,
 * reconciliation and dead letters. Every route but login sits behind {@link SessionGuard}.
 */
@Module({
  imports: [RulesModule, RiskModule, ReconciliationModule],
  controllers: [
    AuthController,
    OverviewController,
    OperationsController,
    StreamController,
    PlayersController,
    DecisionsController,
    RulesController,
  ],
  providers: [
    Reflector,
    SessionGuard,
    {
      provide: RulesAdminService,
      inject: [RulesService],
      useFactory: (rules: RulesService) => new RulesAdminService(rules),
    },
    {
      provide: StreamOpener,
      inject: [BackofficeStream, AuthService],
      useFactory: (stream: BackofficeStream, auth: AuthService) => new StreamOpener(stream, auth),
    },
    {
      provide: LoginRateLimiter,
      inject: [BackofficeDatabaseService],
      useFactory: (database: BackofficeDatabaseService) => new LoginRateLimiter(poolOf(database)),
    },
    {
      provide: SessionRepository,
      inject: [BackofficeDatabaseService],
      useFactory: (database: BackofficeDatabaseService) => new SessionRepository(poolOf(database)),
    },
    {
      provide: AuthService,
      inject: [SessionRepository, LoginRateLimiter],
      useFactory: (repository: SessionRepository, limiter: LoginRateLimiter) =>
        new AuthService(repository, limiter),
    },
    {
      provide: DecisionsRepository,
      inject: [BackofficeDatabaseService],
      useFactory: (database: BackofficeDatabaseService) =>
        new DecisionsRepository(poolOf(database)),
    },
    {
      provide: DecisionsService,
      inject: [DecisionsRepository],
      useFactory: (repository: DecisionsRepository) => new DecisionsService(repository),
    },
    {
      provide: PlayersRepository,
      inject: [BackofficeDatabaseService],
      useFactory: (database: BackofficeDatabaseService) => new PlayersRepository(poolOf(database)),
    },
    {
      provide: PlayersService,
      inject: [PlayersRepository, RulesService, OverrideService],
      useFactory: (
        repository: PlayersRepository,
        rules: RulesService,
        overrides: OverrideService,
      ) => new PlayersService(repository, rules, overrides),
    },
    {
      provide: OperationsRepository,
      inject: [BackofficeDatabaseService],
      useFactory: (database: BackofficeDatabaseService) =>
        new OperationsRepository(poolOf(database)),
    },
    {
      provide: OperationsService,
      inject: [OperationsRepository],
      useFactory: (repository: OperationsRepository) => new OperationsService(repository),
    },
    {
      provide: OverviewRepository,
      inject: [BackofficeDatabaseService],
      useFactory: (database: BackofficeDatabaseService) => new OverviewRepository(poolOf(database)),
    },
    {
      provide: OverviewService,
      inject: [OverviewRepository, ReconciliationService],
      useFactory: (repository: OverviewRepository, reconciliation: ReconciliationService) =>
        new OverviewService(repository, reconciliation),
    },
    {
      provide: BackofficeStream,
      inject: [OverviewService, DecisionsRepository],
      useFactory: (overview: OverviewService, decisions: DecisionsRepository) =>
        new BackofficeStream(overview, decisions),
    },
    {
      provide: DeadLettersRepository,
      inject: [BackofficeDatabaseService],
      useFactory: (database: BackofficeDatabaseService) =>
        new DeadLettersRepository(poolOf(database)),
    },
    {
      provide: DeadLettersService,
      inject: [DeadLettersRepository],
      useFactory: (repository: DeadLettersRepository) => new DeadLettersService(repository),
    },
  ],
})
export class BackofficeModule {}
