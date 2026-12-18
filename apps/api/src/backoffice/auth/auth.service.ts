import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { HttpStatus } from '@nestjs/common';
import type { Operator } from 'contracts';
import { ApiException } from '../../http/api-exception';
import { assertNever } from '../assert-never';
import type { LoginRateLimiter } from './login-rate-limiter';
import { hashPassword, verifyPassword } from './password';
import type { SessionOperator, SessionRepository } from './session.repository';

/** Absolute session lifetime: one working shift; then the operator logs in again. */
export const SESSION_TTL_SECONDS = 8 * 60 * 60;
const TOKEN_BYTES = 32;
/** base64url of 32 bytes, unpadded. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export interface LoginCommand {
  /** Network identity of the caller, for the rate limiter. */
  readonly client: string;
  readonly username: string;
  readonly password: string;
}

export type LoginOutcome =
  | { readonly kind: 'LOGGED_IN'; readonly operator: Operator; readonly token: string }
  | { readonly kind: 'INVALID_CREDENTIALS' }
  | { readonly kind: 'RATE_LIMITED'; readonly retryAfterSeconds: number };

/** One message for every login failure: it must not tell an unknown account from a wrong password. */
const INVALID_CREDENTIALS = 'Invalid username or password';

function digestOf(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest();
}

/**
 * Operator authentication (spec 004, conventions/05): argon2id verification, uniform failures
 * (an unknown account costs one verification against a throwaway hash, so timing does not reveal
 * which accounts exist), random 256-bit session tokens stored only as their SHA-256.
 */
export class AuthService {
  private readonly decoyHash: Promise<string>;

  constructor(
    private readonly repository: SessionRepository,
    private readonly limiter: LoginRateLimiter,
  ) {
    this.decoyHash = hashPassword(randomUUID());
    // Awaited on the first unknown-account login; never an unhandled rejection meanwhile.
    this.decoyHash.catch(() => undefined);
  }

  async login(command: LoginCommand): Promise<LoginOutcome> {
    const decision = await this.limiter.check(command.client, command.username);
    if (!decision.isAllowed) {
      return { kind: 'RATE_LIMITED', retryAfterSeconds: decision.retryAfterSeconds };
    }
    await this.limiter.recordAttempt(command.client);

    const stored = await this.repository.findOperator(command.username);
    const hash = stored?.passwordHash ?? (await this.decoyHash);
    const isMatch = await verifyPassword(hash, command.password);
    if (!stored || !isMatch) {
      await this.limiter.recordFailure(command.client, command.username);
      return { kind: 'INVALID_CREDENTIALS' };
    }
    await this.limiter.recordSuccess(command.client, command.username);

    const token = randomBytes(TOKEN_BYTES).toString('base64url');
    await this.repository.createSession(digestOf(token), stored.username, SESSION_TTL_SECONDS);
    return { kind: 'LOGGED_IN', operator: { username: stored.username, role: stored.role }, token };
  }

  /** {@link login} for HTTP: the operator and session token, or the contract error (401, 429 with Retry-After). */
  async signIn(command: LoginCommand): Promise<{ operator: Operator; token: string }> {
    const outcome = await this.login(command);
    switch (outcome.kind) {
      case 'LOGGED_IN':
        return { operator: outcome.operator, token: outcome.token };
      case 'INVALID_CREDENTIALS':
        throw new ApiException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', INVALID_CREDENTIALS);
      case 'RATE_LIMITED':
        throw new ApiException(
          HttpStatus.TOO_MANY_REQUESTS,
          'RATE_LIMITED',
          'Too many login attempts',
        ).withHeaders({ 'retry-after': String(outcome.retryAfterSeconds) });
      default:
        return assertNever(outcome);
    }
  }

  /** The operator of a live session, or undefined for a missing, malformed, expired or revoked token. */
  authenticate(token: string | undefined): Promise<SessionOperator | undefined> {
    if (token === undefined || !TOKEN_PATTERN.test(token)) return Promise.resolve(undefined);
    return this.repository.findLiveSession(digestOf(token));
  }

  async logout(token: string): Promise<void> {
    await this.repository.revokeSession(digestOf(token));
  }
}
