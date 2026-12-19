import { createHash } from 'node:crypto';
import type { Pool } from 'pg';

/** Failed logins of one account from one client allowed per window (conventions/05). */
export const MAX_FAILURES_PER_ACCOUNT = 5;
/** Login attempts of one client allowed per window, whatever the account name. */
export const MAX_ATTEMPTS_PER_CLIENT = 30;
/** Fixed window of both counters. Short on purpose: a lock-out of the public demo accounts lasts a minute. */
export const RATE_WINDOW_MS = 60_000;
const MS_PER_SECOND = 1_000;
/** Expired windows swept per call, so a spray of names cannot grow the table without bound. */
const SWEEP_BATCH = 100;

export type RateDecision =
  { readonly isAllowed: true } | { readonly isAllowed: false; readonly retryAfterSeconds: number };

interface BlockRow {
  readonly key: string;
  readonly count: number;
  readonly retry_ms: number;
}

/**
 * Login limiter with fixed-window counters in Postgres, so every replica shares them (T40a, D125;
 * replaces the per-replica in-memory one of D112). Two counters: failures per (client, account),
 * so guessing one password is slow without locking that account for every other client; and
 * attempts per client, so a client cannot spray many account names. Each increment is one atomic
 * upsert, so concurrent replicas never lose a count. Times come from the database clock unless a
 * test injects one.
 */
export class LoginRateLimiter {
  constructor(
    private readonly pool: Pool,
    private readonly now?: () => Date,
    /** Prefix of every key: the player login keeps its own counters apart from the operators' (T55). */
    private readonly scope = '',
  ) {}

  /** Whether a login of `username` from `client` may be tried now. */
  async check(client: string, username: string): Promise<RateDecision> {
    const failureKey = this.scope + accountKey(client, username);
    const attemptKey = this.scope + clientKey(client);
    const { rows } = await this.pool.query<BlockRow>(
      `SELECT key, count,
              floor(extract(epoch FROM (started_at + $2 * interval '1 millisecond' - ${clock('$3')})) * 1000)::int AS retry_ms
         FROM login_rate_windows
        WHERE key = ANY($1::text[])
          AND started_at + $2 * interval '1 millisecond' > ${clock('$3')}`,
      [[failureKey, attemptKey], RATE_WINDOW_MS, this.clockParam()],
    );
    const retryMs = Math.max(
      0,
      ...rows
        .filter(
          (row) =>
            row.count >=
            (row.key === attemptKey ? MAX_ATTEMPTS_PER_CLIENT : MAX_FAILURES_PER_ACCOUNT),
        )
        .map((row) => row.retry_ms),
    );
    if (retryMs <= 0) return { isAllowed: true };
    return { isAllowed: false, retryAfterSeconds: Math.max(1, Math.ceil(retryMs / MS_PER_SECOND)) };
  }

  /**
   * Takes one login slot before the password is verified (T40, D149). The guess is counted as a
   * failure up front and {@link recordSuccess} clears it, so requests sent in parallel cannot all
   * pass {@link check} before the first failure is written: each gets its own count back from the
   * atomic increment, and those above the limit are refused without being verified.
   */
  async admit(client: string, username: string): Promise<RateDecision> {
    const decision = await this.check(client, username);
    if (!decision.isAllowed) return decision;
    const attempts = await this.recordAttempt(client);
    const failures = await this.recordFailure(client, username);
    if (attempts <= MAX_ATTEMPTS_PER_CLIENT && failures <= MAX_FAILURES_PER_ACCOUNT) {
      return decision;
    }
    return this.check(client, username);
  }

  /** Counts one attempt of the client; returns the count of the current window. */
  recordAttempt(client: string): Promise<number> {
    return this.increment(this.scope + clientKey(client));
  }

  /** Counts one failure of the account on this client; returns the count of the current window. */
  recordFailure(client: string, username: string): Promise<number> {
    return this.increment(this.scope + accountKey(client, username));
  }

  async recordSuccess(client: string, username: string): Promise<void> {
    await this.pool.query('DELETE FROM login_rate_windows WHERE key = $1', [
      this.scope + accountKey(client, username),
    ]);
  }

  private async increment(key: string): Promise<number> {
    const params = [key, RATE_WINDOW_MS, this.clockParam()];
    const expired = `login_rate_windows.started_at + $2 * interval '1 millisecond' <= ${clock('$3')}`;
    const { rows } = await this.pool.query<{ count: number }>(
      `INSERT INTO login_rate_windows (key, count, started_at) VALUES ($1, 1, ${clock('$3')})
       ON CONFLICT (key) DO UPDATE SET
         count = CASE WHEN ${expired} THEN 1 ELSE login_rate_windows.count + 1 END,
         started_at = CASE WHEN ${expired} THEN ${clock('$3')} ELSE login_rate_windows.started_at END
       RETURNING count`,
      params,
    );
    await this.pool.query(
      `DELETE FROM login_rate_windows WHERE key IN (
         SELECT key FROM login_rate_windows
          WHERE started_at + $1 * interval '1 millisecond' <= ${clock('$2')}
          LIMIT ${String(SWEEP_BATCH)} FOR UPDATE SKIP LOCKED)`,
      [RATE_WINDOW_MS, this.clockParam()],
    );
    return rows[0]?.count ?? 0;
  }

  private clockParam(): string | null {
    return this.now ? this.now().toISOString() : null;
  }
}

/** The injected time when there is one, else the database clock. */
function clock(parameter: string): string {
  return `COALESCE(${parameter}::timestamptz, now())`;
}

function accountKey(client: string, username: string): string {
  const account = createHash('sha256').update(username.toLowerCase(), 'utf8').digest('hex');
  return `f:${client}:${account}`;
}

function clientKey(client: string): string {
  return `a:${client}`;
}
