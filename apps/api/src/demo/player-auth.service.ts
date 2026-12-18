import { randomUUID } from 'node:crypto';
import { HttpStatus } from '@nestjs/common';
import type { PlayerAuthState, PlayerLoginRequest, PlayerSession } from 'contracts';
import type { LoginRateLimiter } from '../backoffice/auth/login-rate-limiter';
import { hashPassword, verifyPassword } from '../backoffice/auth/password';
import { ApiException } from '../http/api-exception';
import type { DemoRepository } from './demo.repository';

/** One message for every login failure: it must not tell an unknown account from a wrong password. */
const INVALID_CREDENTIALS = 'Invalid username or password';

/**
 * Login of the fixed demo accounts (T55, D924). The web BFF issues the session token; the API checks the
 * password (argon2id, constant-time) and owns `token_version`, which logout raises. An unknown user costs one
 * verification against a throwaway hash, so the answer and its timing match a wrong password.
 */
export class PlayerAuthService {
  private readonly decoyHash: Promise<string>;

  constructor(
    private readonly players: DemoRepository,
    private readonly limiter: LoginRateLimiter,
  ) {
    this.decoyHash = hashPassword(randomUUID());
    this.decoyHash.catch(() => undefined);
  }

  async login(command: PlayerLoginRequest): Promise<PlayerSession> {
    const decision = await this.limiter.check(command.client, command.username);
    if (!decision.isAllowed) {
      throw new ApiException(
        HttpStatus.TOO_MANY_REQUESTS,
        'RATE_LIMITED',
        'Too many login attempts',
      ).withHeaders({ 'retry-after': String(decision.retryAfterSeconds) });
    }
    await this.limiter.recordAttempt(command.client);
    const account = await this.players.findLoginAccount(command.username);
    const isMatch = await verifyPassword(
      account?.passwordHash ?? (await this.decoyHash),
      command.password,
    );
    const balance = account === null ? null : await this.players.findWallet(account.playerId);
    if (account === null || !isMatch || balance === null) {
      await this.limiter.recordFailure(command.client, command.username);
      throw new ApiException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', INVALID_CREDENTIALS);
    }
    await this.limiter.recordSuccess(command.client, command.username);
    return {
      playerId: account.playerId,
      displayName: account.displayName,
      tokenVersion: account.tokenVersion,
      balance,
    };
  }

  async authState(playerId: string): Promise<PlayerAuthState> {
    const tokenVersion = await this.players.tokenVersion(playerId);
    if (tokenVersion === null) throw unknownPlayer();
    return { tokenVersion };
  }

  /** Logout: every token issued so far carries a lower version and is refused from now on. */
  async revoke(playerId: string): Promise<void> {
    if (!(await this.players.bumpTokenVersion(playerId))) throw unknownPlayer();
  }
}

const unknownPlayer = (): ApiException =>
  new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Unknown demo player');
