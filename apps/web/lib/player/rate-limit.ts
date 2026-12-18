/** Fixed-window counter per key, in memory (one per web replica; D913). */
export interface RateLimiter {
  /** Counts one hit; returns 0 when allowed, otherwise the seconds until the window resets. */
  take: (key: string) => number;
}

export interface RateLimiterOptions {
  limit: number;
  windowMs: number;
  /** Most keys kept at once; beyond it the oldest window is forgotten, so memory stays bounded. */
  maxKeys?: number;
  now?: () => number;
}

const DEFAULT_MAX_KEYS = 10_000;
const MS_PER_SECOND = 1000;

interface Window {
  start: number;
  count: number;
}

/**
 * Memory is bounded by `maxKeys`: expired windows are swept at most once per window length (so a full
 * map never costs a scan per request), and when the map is still full the oldest key is dropped.
 */
export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  const { limit, windowMs, maxKeys = DEFAULT_MAX_KEYS, now = Date.now } = options;
  const windows = new Map<string, Window>();
  let lastSweep = now();

  function makeRoom(time: number): void {
    if (time - lastSweep >= windowMs) {
      lastSweep = time;
      for (const [key, window] of windows) if (time - window.start >= windowMs) windows.delete(key);
    }
    while (windows.size >= maxKeys) {
      const oldest = windows.keys().next();
      if (oldest.done === true) return;
      windows.delete(oldest.value);
    }
  }

  return {
    take: (key) => {
      const time = now();
      const current = windows.get(key);
      if (!current || time - current.start >= windowMs) {
        windows.delete(key);
        makeRoom(time);
        windows.set(key, { start: time, count: 1 });
        return 0;
      }
      current.count += 1;
      if (current.count <= limit) return 0;
      return Math.max(1, Math.ceil((current.start + windowMs - time) / MS_PER_SECOND));
    },
  };
}

/**
 * The visitor's address: the first X-Forwarded-For entry. In production Caddy sets that header itself
 * from Cf-Connecting-Ip (infra/prod/caddy/Caddyfile), so a browser cannot choose it; Next fills it with
 * the socket peer when no proxy sent one.
 */
export function clientAddress(request: Request): string {
  const first = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '';
  return first === '' ? 'direct' : first;
}
