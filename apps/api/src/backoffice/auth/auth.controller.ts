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
import { Public } from '../../http/public.decorator';
import { ZodValidationPipe } from '../../http/zod-validation.pipe';
import { AuthService, SESSION_TTL_SECONDS } from './auth.service';
import { clearedSessionCookie, sessionCookie } from './cookie';
import { AnyRole, CurrentSession, SessionGuard, type AuthenticatedSession } from './session.guard';

/** Back-office session: contract operations `login`, `logout`, `me` (spec 004). */
@Controller('v1/backoffice/auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  /** The only public back-office route; rate limited per client and account (D112). */
  @Post('login')
  @Public()
  @HttpCode(HttpStatus.OK)
  async login(
    @Body(new ZodValidationPipe(LoginRequestSchema)) body: LoginRequest,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<Operator> {
    const { operator, token } = await this.auth.signIn({ client: request.ip, ...body });
    void reply.header('set-cookie', sessionCookie(token, SESSION_TTL_SECONDS));
    void reply.header('cache-control', 'no-store');
    return operator;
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
