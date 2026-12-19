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
  type DemoResultsRequest,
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
import { decideLegacyResults, prefixtureInstanceOf, preliveInstanceOf } from './legacy-results';
import {
  generateMatch,
  listCatalogue,
  newMatchId,
  resultsOf,
  type GoalModel,
} from './match-generator';

/** A demo id must be exactly valid (catalogue or minted), in any case; other ids are not demo ids (T47a H2). */
const DemoEventIdSchema = EventIdSchema.refine((id) => classifyDemoEvent(id) !== 'invalid', {
  error: 'not a demo match id',
});
const eventIdPipe = new ZodValidationPipe(DemoEventIdSchema);
const optionalEventIdPipe = new ZodValidationPipe(DemoEventIdSchema.optional());
const resultsBodyPipe = new ZodValidationPipe(DemoResultsRequestSchema);
const viewerPipe = new ZodValidationPipe(PlayerIdSchema.optional());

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
  getMatch(
    @Query('matchId', optionalEventIdPipe) matchId?: string,
    @Query('playerId', viewerPipe) playerId?: string,
  ): DemoMatch {
    return generateMatch(
      matchId ?? newMatchId(),
      new Date(),
      this.config.demoResultSecret,
      playerId,
    );
  }

  /** The seeded catalogue: several leagues, live and upcoming (T47). */
  @Get('matches')
  listMatches(@Query('playerId', viewerPipe) playerId?: string): Promise<DemoMatch[]> {
    return listCatalogue(new Date(), this.config.demoResultSecret, playerId);
  }

  /**
   * The outcome of the selection a bet took on this match (T47b). It is drawn from the timeline of
   * that player in the instance stored with the bet: no time comes from the caller (N1), no other
   * outcome of the match is returned (N4) and another player gets other outcomes (N2).
   * Callers settle through `/v1/wallet/settle`.
   */
  @Post('matches/:matchId/results')
  @HttpCode(HttpStatus.OK)
  async finishMatch(
    @Param('matchId', eventIdPipe) matchId: string,
    @Body(resultsBodyPipe) body: DemoResultsRequest,
  ): Promise<DemoMatchResults> {
    const bet = await this.players.bet(body.playerId, body.reserveId);
    const leg = bet.selections.find((item) => item.eventId === matchId);
    if (leg !== undefined && (await this.players.isLegacyBet(body.reserveId))) {
      // A bet 18de93a left open: decided exactly as that version would have (T47c, D140).
      return decideLegacyResults(matchId, this.config.demoResultSecret);
    }
    if (leg?.selectionId === undefined) {
      throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'The bet has no selection here');
    }
    const { instance, goalModel } = await this.pricedOn(matchId, bet);
    const decided = resultsOf(
      { matchId, secret: this.config.demoResultSecret, instance, playerId: body.playerId },
      goalModel,
    );
    const outcomes = decided.outcomes.filter(
      (item) => item.market === leg.market && item.selectionId === leg.selectionId,
    );
    if (outcomes.length === 0) {
      throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'The bet has no selection here');
    }
    return { matchId, outcomes };
  }

  /**
   * The instance and goal model a bet was priced on. A bet open at a schedule upgrade keeps its
   * instance (D146, D161), and with it the goal model from before D161.
   */
  private async pricedOn(
    matchId: string,
    bet: DemoBet,
  ): Promise<{ instance: number; goalModel: GoalModel }> {
    const createdAt = new Date(bet.createdAt);
    if (await this.players.isPrefixtureBet(bet.reserveId)) {
      return { instance: prefixtureInstanceOf(matchId, createdAt), goalModel: 'pre-goals' };
    }
    if (await this.players.isPreliveBet(bet.reserveId)) {
      return { instance: preliveInstanceOf(matchId, createdAt), goalModel: 'pre-goals' };
    }
    return { instance: instanceOf(matchId, createdAt), goalModel: 'current' };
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
