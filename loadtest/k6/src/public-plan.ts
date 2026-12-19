// Pure logic of the public-URL load test (T61): the request budget under the per-IP limits of the web
// replicas, the bet the scenario places, and the runner's arguments. No k6 imports, so Vitest can test it.

/**
 * The limits of the player BFF (apps/web/lib/player/limits.ts, D913), per visitor address and per web
 * replica. `public-plan.test.ts` reads that file and fails when these two numbers drift from it.
 */
export const REQUESTS_PER_MINUTE_PER_REPLICA = 300;
export const LOGINS_PER_MINUTE_PER_REPLICA = 20;
/** Caddy round-robins two web replicas (infra/prod/caddy/Caddyfile); one source address is split between them. */
export const WEB_REPLICAS = 2;
/** The fixed demo accounts player1..player5 (D924); D149 allows 5 simultaneous logins of one account per address. */
export const DEMO_ACCOUNTS = 5;
/** Never plan above this share of the limit: the rest is headroom for a skewed round robin and a retry. */
export const MAX_LIMIT_SHARE = 0.8;

/** matches, match, bet, my bets and settle: every call of an iteration counts against the BFF limit. */
export const REQUESTS_PER_ITERATION = 5;
/** Login and the demo top-up of a virtual user's first iteration also pass through the limiter. */
export const SESSION_REQUESTS = 2;
export const DEFAULT_RATE_PER_MINUTE = 60;
export const DEFAULT_DURATION = '3m';
/** Virtual users: at most one login each, so the login limit and D149 hold. */
export const MAX_VIRTUAL_USERS = 10;

export interface PublicPlan {
  iterations: number;
  /** Requests per second the source sends, at the most. */
  requestsPerSecond: number;
  /** Requests per minute one web replica sees from this address, with the sign-in burst of the first minute. */
  peakPerReplicaPerMinute: number;
  /** `peakPerReplicaPerMinute` over the limit; refused above `MAX_LIMIT_SHARE`. */
  limitShare: number;
  loginsPerReplica: number;
}

export function publicPlan(ratePerMinute: number, durationSeconds: number): PublicPlan {
  const steady = (ratePerMinute * REQUESTS_PER_ITERATION) / WEB_REPLICAS;
  const sessions = (MAX_VIRTUAL_USERS * SESSION_REQUESTS) / WEB_REPLICAS;
  const peak = steady + sessions;
  return {
    iterations: Math.floor((ratePerMinute * durationSeconds) / 60) + 1,
    requestsPerSecond: (ratePerMinute * REQUESTS_PER_ITERATION) / 60,
    peakPerReplicaPerMinute: peak,
    limitShare: peak / REQUESTS_PER_MINUTE_PER_REPLICA,
    loginsPerReplica: MAX_VIRTUAL_USERS / WEB_REPLICAS,
  };
}

/** The most iterations per minute that stay inside `MAX_LIMIT_SHARE`. */
export function maxRatePerMinute(): number {
  const room =
    MAX_LIMIT_SHARE * REQUESTS_PER_MINUTE_PER_REPLICA -
    (MAX_VIRTUAL_USERS * SESSION_REQUESTS) / WEB_REPLICAS;
  return Math.floor((room * WEB_REPLICAS) / REQUESTS_PER_ITERATION);
}

/** One account per virtual user, spread over player1..player5. */
export function accountFor(vu: number): string {
  return `player${String(((Math.max(1, vu) - 1) % DEMO_ACCOUNTS) + 1)}`;
}

export type Outcome = 'ok' | 'rate_limited' | 'error';

/** 429 is the BFF's documented refusal; every other non-200 is an error of the run. */
export function classify(status: number): Outcome {
  if (status === 200) return 'ok';
  return status === 429 ? 'rate_limited' : 'error';
}

interface Selection {
  selectionId: string;
  odds: string;
}
interface Market {
  market: string;
  isSuspended: boolean;
  selections: Selection[];
}
export interface MatchView {
  matchId: string;
  startsAt: string;
  isLive: boolean;
  phase: string;
  markets: Market[];
}

export interface BetChoice {
  matchId: string;
  market: string;
  selectionId: string;
  odds: string;
  startsAt: string;
}

/** A selection of an open market of an upcoming match (phase PRE), the match chosen by `seed`; null when there is none. */
export function chooseBet(matches: readonly MatchView[], seed: number): BetChoice | null {
  const upcoming = matches.filter((match) => match.phase === 'PRE' && !match.isLive);
  for (let step = 0; step < upcoming.length; step += 1) {
    const match = upcoming[(Math.abs(seed) + step) % upcoming.length];
    const market = match?.markets.find((item) => !item.isSuspended && item.selections.length > 0);
    const selection = market?.selections[0];
    if (match && market && selection) {
      return {
        matchId: match.matchId,
        market: market.market,
        selectionId: selection.selectionId,
        odds: selection.odds,
        startsAt: match.startsAt,
      };
    }
  }
  return null;
}

/** The body of `POST /api/wallet/bet`: the key names the attempt, odds and kickoff are the ones the player saw (T68, T69, T124). */
export function betBody(key: string, choice: BetChoice, stake = '1.00'): Record<string, unknown> {
  return {
    key,
    matchId: choice.matchId,
    stake,
    picks: [
      {
        market: choice.market,
        selectionId: choice.selectionId,
        odds: choice.odds,
        startsAt: choice.startsAt,
      },
    ],
  };
}

export interface PublicArgs {
  url: string;
  ratePerMinute: number;
  duration: string;
}

/** `--url https://host [--rate iterations-per-minute] [--duration 30s|3m|1h]`; the rate is checked against the limits. */
export function parsePublicArgs(argv: readonly string[]): PublicArgs {
  const args: PublicArgs = {
    url: '',
    ratePerMinute: DEFAULT_RATE_PER_MINUTE,
    duration: DEFAULT_DURATION,
  };
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1] ?? '';
    if (flag === '--url' && /^https:\/\/[^/\s]+\/?$/.test(value))
      args.url = value.replace(/\/$/, '');
    else if (flag === '--rate' && Number.isInteger(Number(value)) && Number(value) > 0)
      args.ratePerMinute = Number(value);
    else if (flag === '--duration' && /^\d+(s|m|h)$/.test(value)) args.duration = value;
    else
      throw new Error(
        `bad option ${String(flag)} ${value} (--url https://host, --rate N per minute, --duration 3m)`,
      );
  }
  if (args.url === '') throw new Error('--url https://host is required (the public play host)');
  const ceiling = maxRatePerMinute();
  if (args.ratePerMinute > ceiling)
    throw new Error(
      `--rate ${String(args.ratePerMinute)} per minute would pass ${String(MAX_LIMIT_SHARE * 100)}% of the per-address limit of the web replicas (at most ${String(ceiling)})`,
    );
  return args;
}
