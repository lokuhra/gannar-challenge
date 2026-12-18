import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  CreateDemoPlayersRequestSchema,
  EventIdSchema,
  PlayerIdSchema,
  type Balance,
  type DemoBet,
  type CreateDemoPlayersRequest,
  type DemoMatch,
  type DemoMatchResults,
  type DemoPlayer,
} from 'contracts';
import { z } from 'zod';
import { APP_CONFIG, type AppConfig } from '../config/app-config';
import { ZodValidationPipe } from '../http/zod-validation.pipe';
import { ProviderKeyGuard } from '../wallet/provider-key.guard';
import { DemoService } from './demo.service';
import { decideResults, generateCatalogue, generateMatch, newMatchId } from './match-generator';

const eventIdPipe = new ZodValidationPipe(EventIdSchema);
const optionalEventIdPipe = new ZodValidationPipe(EventIdSchema.optional());

/** Demo data for the player front and the simulator (spec 004). Same provider key as the wallet. */
@Controller('v1/demo')
@UseGuards(ProviderKeyGuard)
export class DemoController {
  constructor(
    @Inject(DemoService) private readonly players: DemoService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** A new match per call unless `matchId` is given (then the same id gives the same match). */
  @Get('match')
  getMatch(@Query('matchId', optionalEventIdPipe) matchId?: string): DemoMatch {
    return generateMatch(matchId ?? newMatchId(), new Date(), this.config.demoResultSecret);
  }

  /** The seeded catalogue: several leagues, live and upcoming (T47). */
  @Get('matches')
  listMatches(): DemoMatch[] {
    return generateCatalogue(new Date(), this.config.demoResultSecret);
  }

  /** Outcomes only, one per selection (D904); callers settle through `/v1/wallet/settle`. */
  @Post('matches/:matchId/results')
  @HttpCode(HttpStatus.OK)
  finishMatch(@Param('matchId', eventIdPipe) matchId: string): DemoMatchResults {
    return decideResults(matchId, this.config.demoResultSecret);
  }

  @Get('players')
  listPlayers(): Promise<DemoPlayer[]> {
    return this.players.listPlayers();
  }

  @Post('players')
  createPlayers(
    @Body(new ZodValidationPipe(CreateDemoPlayersRequestSchema)) request: CreateDemoPlayersRequest,
  ): Promise<DemoPlayer[]> {
    return this.players.createPlayers(request.players);
  }

  @Get('players/:playerId/wallet')
  getWallet(
    @Param('playerId', new ZodValidationPipe(PlayerIdSchema)) playerId: string,
  ): Promise<Balance> {
    return this.players.wallet(playerId);
  }

  /** Latest bets of one player (the player front's account menu); never lists another player's. */
  @Get('players/:playerId/bets')
  listBets(
    @Param('playerId', new ZodValidationPipe(PlayerIdSchema)) playerId: string,
    @Query('limit', new ZodValidationPipe(z.coerce.number().int().min(1).max(20).default(5)))
    limit: number,
  ): Promise<DemoBet[]> {
    return this.players.bets(playerId, limit);
  }
}
