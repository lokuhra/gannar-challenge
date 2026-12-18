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
  DemoResultsRequestSchema,
  EventIdSchema,
  classifyDemoEvent,
  instanceOf,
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
import { ApiException } from '../http/api-exception';
import { ZodValidationPipe } from '../http/zod-validation.pipe';
import { ProviderKeyGuard } from '../wallet/provider-key.guard';
import { DemoService } from './demo.service';
import { decideResults, generateCatalogue, generateMatch, newMatchId } from './match-generator';

/** A demo id must be exactly valid (catalogue or minted), in any case; other ids are not demo ids (T47a H2). */
const DemoEventIdSchema = EventIdSchema.refine((id) => classifyDemoEvent(id) !== 'invalid', {
  error: 'not a demo match id',
});
const eventIdPipe = new ZodValidationPipe(DemoEventIdSchema);
const optionalEventIdPipe = new ZodValidationPipe(DemoEventIdSchema.optional());
const resultsBodyPipe = new ZodValidationPipe(DemoResultsRequestSchema.optional());

/** Tolerated clock difference between the BFF and the API when it names the moment of a bet. */
const CLOCK_SKEW_MS = 5_000;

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
  finishMatch(
    @Param('matchId', eventIdPipe) matchId: string,
    @Body(resultsBodyPipe) body?: { at?: string },
  ): DemoMatchResults {
    const now = new Date();
    const at = body?.at === undefined ? now : new Date(body.at);
    if (at.getTime() > now.getTime() + CLOCK_SKEW_MS) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', 'at is in the future');
    }
    return decideResults(matchId, this.config.demoResultSecret, instanceOf(matchId, at));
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
