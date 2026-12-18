/** Failed logins of one account from one client allowed per window (conventions/05). */
export const MAX_FAILURES_PER_ACCOUNT = 5;
/** Login attempts of one client allowed per window, whatever the account name. */
export const MAX_ATTEMPTS_PER_CLIENT = 30;
/** Fixed window of both counters. Short on purpose: a lock-out of the public demo accounts lasts a minute. */
export const RATE_WINDOW_MS = 60_000;
/** Above this many tracked keys, expired windows are swept (bounded memory under a spray of names). */
const SWEEP_THRESHOLD = 10_000;
const MS_PER_SECOND = 1_000;

export type RateDecision =
  { readonly isAllowed: true } | { readonly isAllowed: false; readonly retryAfterSeconds: number };

interface Window {
  count: number;
  readonly startedAt: number;
}

/**
 * In-memory fixed-window login limiter, per replica (D112). Two counters: failures per
 * (client, account), so guessing one password is slow without locking that account for every other
 * client; and attempts per client, so a client cannot spray many account names.
 */
export class LoginRateLimiter {
  private readonly failures = new Map<string, Window>();
  private readonly attempts = new Map<string, Window>();

  constructor(private readonly now: () => number = Date.now) {}

  /** Whether a login of `username` from `client` may be tried now. */
  check(client: string, username: string): RateDecision {
    const blockedUntil = Math.max(
      this.blockedUntil(this.failures, accountKey(client, username), MAX_FAILURES_PER_ACCOUNT),
      this.blockedUntil(this.attempts, client, MAX_ATTEMPTS_PER_CLIENT),
    );
    if (blockedUntil <= this.now()) return { isAllowed: true };
    return {
      isAllowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((blockedUntil - this.now()) / MS_PER_SECOND)),
    };
  }

  recordAttempt(client: string): void {
    this.increment(this.attempts, client);
  }

  recordFailure(client: string, username: string): void {
    this.increment(this.failures, accountKey(client, username));
  }

  recordSuccess(client: string, username: string): void {
    this.failures.delete(accountKey(client, username));
  }

  /** End of the current window when it reached `max`, else 0. */
  private blockedUntil(windows: Map<string, Window>, key: string, max: number): number {
    const window = this.liveWindow(windows, key);
    return window && window.count >= max ? window.startedAt + RATE_WINDOW_MS : 0;
  }

  private increment(windows: Map<string, Window>, key: string): void {
    const window = this.liveWindow(windows, key);
    if (window) {
      window.count += 1;
      return;
    }
    if (windows.size >= SWEEP_THRESHOLD) this.sweep(windows);
    windows.set(key, { count: 1, startedAt: this.now() });
  }

  private liveWindow(windows: Map<string, Window>, key: string): Window | undefined {
    const window = windows.get(key);
    if (window && this.now() - window.startedAt < RATE_WINDOW_MS) return window;
    if (window) windows.delete(key);
    return undefined;
  }

  private sweep(windows: Map<string, Window>): void {
    for (const [key, window] of windows) {
      if (this.now() - window.startedAt >= RATE_WINDOW_MS) windows.delete(key);
    }
  }
}

function accountKey(client: string, username: string): string {
  return `${client}\u0000${username.toLowerCase()}`;
}
