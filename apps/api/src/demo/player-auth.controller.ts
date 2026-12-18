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
  UseGuards,
} from '@nestjs/common';
import {
  PlayerIdSchema,
  PlayerLoginRequestSchema,
  type PlayerAuthState,
  type PlayerLoginRequest,
  type PlayerSession,
} from 'contracts';
import { ZodValidationPipe } from '../http/zod-validation.pipe';
import { ProviderKeyGuard } from '../wallet/provider-key.guard';
import { PlayerAuthService } from './player-auth.service';

const playerIdPipe = new ZodValidationPipe(PlayerIdSchema);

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
  state(@Param('playerId', playerIdPipe) playerId: string): Promise<PlayerAuthState> {
    return this.auth.authState(playerId);
  }

  @Delete(':playerId/auth')
  @HttpCode(HttpStatus.NO_CONTENT)
  revoke(@Param('playerId', playerIdPipe) playerId: string): Promise<void> {
    return this.auth.revoke(playerId);
  }
}
