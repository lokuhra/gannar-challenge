import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { LoginRequestSchema, type LoginRequest, type Operator } from 'contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ApiException } from '../../http/api-exception';
import { ZodValidationPipe } from '../../http/zod-validation.pipe';
import { AuthService, SESSION_TTL_SECONDS } from './auth.service';
import { clearedSessionCookie, sessionCookie } from './cookie';
import { AnyRole, CurrentSession, SessionGuard, type AuthenticatedSession } from './session.guard';
import { assertNever } from '../assert-never';

/** One message for every login failure: it must not tell an unknown account from a wrong password. */
const INVALID_CREDENTIALS = 'Invalid username or password';

/** Back-office session: contract operations `login`, `logout`, `me` (spec 004). */
@Controller('v1/backoffice/auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  /** The only public back-office route; rate limited per client and account (D112). */
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body(new ZodValidationPipe(LoginRequestSchema)) body: LoginRequest,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<Operator> {
    const outcome = await this.auth.login({ client: request.ip, ...body });
    switch (outcome.kind) {
      case 'LOGGED_IN':
        void reply.header('set-cookie', sessionCookie(outcome.token, SESSION_TTL_SECONDS));
        void reply.header('cache-control', 'no-store');
        return outcome.operator;
      case 'INVALID_CREDENTIALS':
        throw new ApiException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', INVALID_CREDENTIALS);
      case 'RATE_LIMITED':
        void reply.header('retry-after', String(outcome.retryAfterSeconds));
        throw new ApiException(
          HttpStatus.TOO_MANY_REQUESTS,
          'RATE_LIMITED',
          'Too many login attempts',
        );
      default:
        return assertNever(outcome);
    }
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(SessionGuard)
  @AnyRole()
  async logout(
    @CurrentSession() session: AuthenticatedSession,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    await this.auth.logout(session.token);
    void reply.header('set-cookie', clearedSessionCookie());
  }

  @Get('me')
  @UseGuards(SessionGuard)
  @AnyRole()
  me(@CurrentSession() session: AuthenticatedSession): Operator {
    return { username: session.operator.username, role: session.operator.role };
  }
}
