import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Inject,
  Param,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  LevelOverrideRequestSchema,
  PlayerSortSchema,
  RiskLevelSchema,
  type LevelOverrideRequest,
  type PlayerRiskDetail,
  type PlayerRiskSummary,
} from 'contracts';
import { z } from 'zod';
import { ApiException } from '../../http/api-exception';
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
import { assertNever } from '../assert-never';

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

const notFound = (): ApiException =>
  new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Player not found');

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
  async detail(@Param('playerId') playerId: string): Promise<PlayerRiskDetail> {
    const detail = await this.players.detail(playerId);
    if (!detail) throw notFound();
    return detail;
  }

  @Put(':playerId/level-override')
  @AllowRoles('operator')
  async setLevelOverride(
    @Param('playerId') playerId: string,
    @Body(new ZodValidationPipe(LevelOverrideRequestSchema)) body: LevelOverrideRequest,
    @CurrentSession() session: AuthenticatedSession,
  ): Promise<PlayerRiskDetail> {
    const outcome = await this.players.setOverride({
      actor: session.operator,
      playerId,
      level: body.level,
      reason: body.reason,
    });
    switch (outcome.kind) {
      case 'APPLIED':
        return outcome.detail;
      case 'INVALID':
        throw new ApiException(
          HttpStatus.BAD_REQUEST,
          'VALIDATION_FAILED',
          'Override is invalid',
          outcome.issues,
        );
      case 'FORBIDDEN':
        throw new ApiException(HttpStatus.FORBIDDEN, 'FORBIDDEN', 'Role not allowed');
      case 'NOT_FOUND':
        throw notFound();
      default:
        return assertNever(outcome);
    }
  }
}
