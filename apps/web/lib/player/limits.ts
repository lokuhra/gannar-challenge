import { errorResponse } from '../error-response';
import { clientAddress, createRateLimiter, type RateLimiter } from './rate-limit';

/** Per visitor address, per web replica (D913): generous for a person, tight for a script. */
const REQUESTS_PER_MINUTE = 300;
const LOGINS_PER_MINUTE = 20;
const ONE_MINUTE_MS = 60_000;

interface Limits {
  requests: RateLimiter;
  logins: RateLimiter;
}

/** One set per server process, kept on globalThis so Next's per-route module copies share it. */
const KEY = Symbol.for('gannar.player.limits');

function limits(): Limits {
  const holder = globalThis as unknown as Record<symbol, Limits | undefined>;
  holder[KEY] ??= {
    requests: createRateLimiter({ limit: REQUESTS_PER_MINUTE, windowMs: ONE_MINUTE_MS }),
    logins: createRateLimiter({ limit: LOGINS_PER_MINUTE, windowMs: ONE_MINUTE_MS }),
  };
  return holder[KEY];
}

export function tooManyRequests(retryAfterSeconds: number): Response {
  return errorResponse(429, 'RATE_LIMITED', 'too many requests', {
    'retry-after': String(retryAfterSeconds),
  });
}

/** 429 when this address passed the request budget of `/api/wallet/*` and `/api/demo/*`, otherwise null. */
export function rateLimited(request: Request): Response | null {
  const wait = limits().requests.take(clientAddress(request));
  return wait === 0 ? null : tooManyRequests(wait);
}

/** Seconds to wait before this address may try one more login (0 = now); the API adds a per-account backoff. */
export function loginWait(request: Request): number {
  return limits().logins.take(clientAddress(request));
}
