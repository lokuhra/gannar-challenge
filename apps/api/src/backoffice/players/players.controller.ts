import { Body, Controller, Get, Inject, Param, Put, Query, UseGuards } from '@nestjs/common';
import {
  LevelOverrideRequestSchema,
  PlayerSortSchema,
  RiskLevelSchema,
  type LevelOverrideRequest,
  type PlayerRiskDetail,
  type PlayerRiskSummary,
} from 'contracts';
import { z } from 'zod';
import { ZodValidationPipe } from '../../http/zod-validation.pipe';
import {
  AllowRoles,
  AnyRole,
  CurrentSession,
  SessionGuard,
  type AuthenticatedSession,
} from '../auth/session.guard';
import { pageQueryShape, queryPipe, withCursor, type Page } from '../paging';
import { PlayersService } from './players.service';

/** Contract `search`: at most 64 characters. */
const MAX_SEARCH_LENGTH = 64;

const PlayerQuerySchema = z.strictObject({
  ...pageQueryShape,
  level: RiskLevelSchema.optional(),
  isRisky: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  search: z.string().min(1).max(MAX_SEARCH_LENGTH).optional(),
  sort: PlayerSortSchema.default('score'),
});
type PlayerQuery = z.output<typeof PlayerQuerySchema>;

/** Contract operations `listPlayers`, `getPlayer` (both roles) and `setLevelOverride` (operator). */
@Controller('v1/backoffice/players')
@UseGuards(SessionGuard)
export class PlayersController {
  constructor(@Inject(PlayersService) private readonly players: PlayersService) {}

  @Get()
  @AnyRole()
  list(@Query(queryPipe(PlayerQuerySchema)) query: PlayerQuery): Promise<Page<PlayerRiskSummary>> {
    return withCursor(() => this.players.list(query));
  }

  @Get(':playerId')
  @AnyRole()
  detail(@Param('playerId') playerId: string): Promise<PlayerRiskDetail> {
    return this.players.requireDetail(playerId);
  }

  @Put(':playerId/level-override')
  @AllowRoles('operator')
  setLevelOverride(
    @Param('playerId') playerId: string,
    @Body(new ZodValidationPipe(LevelOverrideRequestSchema)) body: LevelOverrideRequest,
    @CurrentSession() session: AuthenticatedSession,
  ): Promise<PlayerRiskDetail> {
    return this.players.applyOverride({
      actor: session.operator,
      playerId,
      level: body.level,
      reason: body.reason,
    });
  }
}
