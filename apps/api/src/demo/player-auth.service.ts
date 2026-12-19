import { randomUUID } from 'node:crypto';
import { HttpStatus } from '@nestjs/common';
import {
  formatMoney,
  type PlayerAuthState,
  type PlayerLoginRequest,
  type PlayerSession,
  type PlayerTopupResult,
} from 'contracts';
import type { LoginRateLimiter } from '../backoffice/auth/login-rate-limiter';
import { hashPassword, verifyPassword } from '../backoffice/auth/password';
import { ApiException } from '../http/api-exception';
import type { DemoRepository } from './demo.repository';

/** Session tokens live 8 h (apps/web/lib/player/session.ts); a revocation is kept that long plus 5 min of clock skew. */
const REVOCATION_MIN_SECONDS = 8 * 60 * 60 + 5 * 60;

/** a balance of 500.00 or more counting the stake of open bets: no top-up; the wallet goes back to 1,000.00; one top-up a minute per account. */
const TOPUP_RULES = {
  thresholdMinor: 50_000n,
  targetMinor: 100_000n,
  cooldownSeconds: 60,
} as const;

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

  async authState(playerId: string, jti: string | undefined): Promise<PlayerAuthState> {
    const state = await this.players.authState(playerId, jti);
    if (state === null) throw unknownPlayer();
    return state;
  }

  /** Logout of one session: only this token id is refused, until the token would have expired. */
  async revokeToken(playerId: string, jti: string, expiresAt: string): Promise<void> {
    if (
      !(await this.players.revokeToken(playerId, jti, new Date(expiresAt), REVOCATION_MIN_SECONDS))
    )
      throw unknownPlayer();
  }

  /**
   * Back to the opening amount for a demo account who lost the wallet: balance plus the stake of open bets under 500.00 (D925, T55b). The
   * credit is its own audited entry and reconciliation counts it; see `demo_topup` in the migration.
   */
  async topUp(playerId: string, key: string): Promise<PlayerTopupResult> {
    const result = await this.players.topUp(playerId, key, TOPUP_RULES);
    const wallet = await this.players.findWallet(playerId);
    if (result === null || wallet === null) throw unknownPlayer();
    return {
      outcome: result.outcome as PlayerTopupResult['outcome'],
      amount: formatMoney(result.amount),
      // what the wallet was right after this top-up (a replay answers as it did then), not "now"
      balance: {
        playerId: wallet.playerId,
        currency: wallet.currency,
        total: formatMoney(result.balance),
        held: formatMoney(result.held),
        available: formatMoney(result.balance - result.held),
      },
      ...(result.retryAfterSeconds > 0 ? { retryAfterSeconds: result.retryAfterSeconds } : {}),
    };
  }

  /** Log out everywhere: every token issued so far carries a lower version and is refused from now on. */
  async revoke(playerId: string): Promise<void> {
    if (!(await this.players.bumpTokenVersion(playerId))) throw unknownPlayer();
  }
}

const unknownPlayer = (): ApiException =>
  new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Unknown demo player');
