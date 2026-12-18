import { errorResponse } from '../error-response';
import { clientAddress, createRateLimiter, type RateLimiter } from './rate-limit';

/** Per visitor address, per web replica (D913): generous for a person, tight for a script. */
const REQUESTS_PER_MINUTE = 300;
const NEW_SESSIONS_PER_HOUR = 30;
const ONE_MINUTE_MS = 60_000;
const ONE_HOUR_MS = 3_600_000;

interface Limits {
  requests: RateLimiter;
  newSessions: RateLimiter;
}

/** One set per server process, kept on globalThis so Next's per-route module copies share it. */
const KEY = Symbol.for('gannar.player.limits');

function limits(): Limits {
  const holder = globalThis as unknown as Record<symbol, Limits | undefined>;
  holder[KEY] ??= {
    requests: createRateLimiter({ limit: REQUESTS_PER_MINUTE, windowMs: ONE_MINUTE_MS }),
    newSessions: createRateLimiter({ limit: NEW_SESSIONS_PER_HOUR, windowMs: ONE_HOUR_MS }),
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

/** Seconds to wait before this address may get one more demo player (0 = now). */
export function newSessionWait(request: Request): number {
  return limits().newSessions.take(clientAddress(request));
}
