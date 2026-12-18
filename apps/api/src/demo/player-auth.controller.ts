import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  PlayerIdSchema,
  PlayerLoginRequestSchema,
  PlayerRevokeTokenRequestSchema,
  PlayerTopupRequestSchema,
  SessionTokenIdSchema,
  type PlayerAuthState,
  type PlayerLoginRequest,
  type PlayerRevokeTokenRequest,
  type PlayerSession,
  type PlayerTopupRequest,
  type PlayerTopupResult,
} from 'contracts';
import { ZodValidationPipe } from '../http/zod-validation.pipe';
import { ProviderKeyGuard } from '../wallet/provider-key.guard';
import { PlayerAuthService } from './player-auth.service';

const playerIdPipe = new ZodValidationPipe(PlayerIdSchema);
const tokenIdPipe = new ZodValidationPipe(SessionTokenIdSchema);
const optionalTokenIdPipe = new ZodValidationPipe(SessionTokenIdSchema.optional());

/** Demo account login for the player BFF (T55, D924): provider key only, the browser never reaches it. */
@Controller('v1/demo/players')
@UseGuards(ProviderKeyGuard)
export class PlayerAuthController {
  constructor(@Inject(PlayerAuthService) private readonly auth: PlayerAuthService) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(
    @Body(new ZodValidationPipe(PlayerLoginRequestSchema)) body: PlayerLoginRequest,
  ): Promise<PlayerSession> {
    return this.auth.login(body);
  }

  @Get(':playerId/auth')
  state(
    @Param('playerId', playerIdPipe) playerId: string,
    @Query('jti', optionalTokenIdPipe) jti?: string,
  ): Promise<PlayerAuthState> {
    return this.auth.authState(playerId, jti);
  }

  @Put(':playerId/revoked-tokens/:jti')
  @HttpCode(HttpStatus.NO_CONTENT)
  revokeToken(
    @Param('playerId', playerIdPipe) playerId: string,
    @Param('jti', tokenIdPipe) jti: string,
    @Body(new ZodValidationPipe(PlayerRevokeTokenRequestSchema)) body: PlayerRevokeTokenRequest,
  ): Promise<void> {
    return this.auth.revokeToken(playerId, jti, body.expiresAt);
  }

  @Post(':playerId/topup')
  @HttpCode(HttpStatus.OK)
  topUp(
    @Param('playerId', playerIdPipe) playerId: string,
    @Body(new ZodValidationPipe(PlayerTopupRequestSchema)) body: PlayerTopupRequest,
  ): Promise<PlayerTopupResult> {
    return this.auth.topUp(playerId, body.key);
  }

  @Delete(':playerId/auth')
  @HttpCode(HttpStatus.NO_CONTENT)
  revoke(@Param('playerId', playerIdPipe) playerId: string): Promise<void> {
    return this.auth.revoke(playerId);
  }
}
