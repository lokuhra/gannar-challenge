// Public-URL load (T61): what a browser can do against the play host, from outside the home network. Every
// virtual user logs in once as one of player1..player5 and reuses its cookie (k6 keeps one jar per VU), then
// loops: list matches, open an event, place a bet on an upcoming match at the odds it just read, my bets, settle.
// The paced rate keeps one source address under the per-IP limits of the web replicas (public-plan.ts), so a 429
// is a finding, not the measurement. See docs/public-load-test.md. Never aimed at production without the owner.
import http from 'k6/http';
import { Counter, Rate } from 'k6/metrics';
import { sleep } from 'k6';
import type { Options } from 'k6/options';
import { summarize, TREND_STATS } from './lib.ts';
import {
  MAX_VIRTUAL_USERS,
  accountFor,
  betBody,
  chooseBet,
  classify,
  type BetChoice,
  type MatchView,
} from './public-plan.ts';

declare const __ENV: Record<string, string | undefined>;
declare const __VU: number;
declare const __ITER: number;

const baseUrl = (__ENV['BASE_URL'] ?? '').replace(/\/+$/, '');
if (!baseUrl.startsWith('https://')) throw new Error('BASE_URL must be the https:// public URL');
const ratePerMinute = Number(__ENV['LOAD_RATE'] ?? 60);
const duration = __ENV['LOAD_DURATION'] ?? '3m';
// The fixed, documented demo password of the demo accounts (D924); override only if the owner rotates it.
const password = __ENV['DEMO_PASSWORD'] ?? 'player-demo';

/** Everything that is not a 200 or the documented 429: 5xx, network, 401, 403, 400. The run's guarantee is zero. */
const unexpectedErrors = new Counter('unexpected_errors');
const rateLimited = new Counter('rate_limited');
const rateLimitedShare = new Rate('rate_limited_share');
const betsAccepted = new Counter('bets_accepted');
const betsRejected = new Counter('bets_rejected');
const noUpcoming = new Counter('no_upcoming_match');

export const options: Options = {
  // k6 empties each VU's cookie jar at the start of every iteration. `signedIn` below lives across iterations, so
  // without this the session cookie was gone on iteration 1 while the script believed it was signed in: bet and
  // my-bets answered 401 on every second iteration (T76). The jar must live as long as `signedIn`.
  noCookiesReset: true,
  scenarios: {
    browser: {
      executor: 'constant-arrival-rate',
      rate: ratePerMinute,
      timeUnit: '1m',
      duration,
      preAllocatedVUs: 5,
      maxVUs: MAX_VIRTUAL_USERS,
    },
  },
  summaryTrendStats: TREND_STATS,
  thresholds: {
    unexpected_errors: ['count==0'],
    'http_req_duration{endpoint:bet}': ['p(99)<300'],
    'http_req_duration{endpoint:settle}': ['p(99)<300'],
    // A few refusals are documented; a run that is mostly refused measured the limiter.
    rate_limited_share: ['rate<0.01'],
  },
};

// Module scope is per virtual user in k6: this VU's session.
let signedIn = false;

interface Answer {
  status: number;
  body: unknown;
}

function parse(text: string | ArrayBuffer | null): unknown {
  if (typeof text !== 'string') return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function call(method: 'GET' | 'POST', path: string, endpoint: string, body?: unknown): Answer {
  const params = {
    headers: { 'content-type': 'application/json', origin: baseUrl },
    tags: { endpoint },
    // 429 is expected here: it is counted on its own, not as a failed request.
    responseCallback: http.expectedStatuses(200, 429),
  };
  const url = `${baseUrl}${path}`;
  const response =
    method === 'GET' ? http.get(url, params) : http.post(url, JSON.stringify(body ?? {}), params);
  const outcome = classify(response.status);
  rateLimitedShare.add(outcome === 'rate_limited');
  if (outcome === 'rate_limited') rateLimited.add(1);
  if (outcome === 'error') {
    unexpectedErrors.add(1);
    console.error(
      `unexpected ${String(response.status)} ${method} ${path} vu=${String(__VU)} iter=${String(__ITER)} signedIn=${String(signedIn)}`,
    );
  }
  return { status: response.status, body: parse(response.body) };
}

function signIn(): boolean {
  const login = call('POST', '/api/player/login', 'login', {
    username: accountFor(__VU),
    password,
  });
  if (login.status !== 200) return false;
  // A no-op above 500.00: keeps the shared demo wallet able to bet (T55a).
  call('POST', '/api/player/topup', 'topup', {});
  return true;
}

export default function (): void {
  if (!signedIn) {
    signedIn = signIn();
    if (!signedIn) {
      // Refused or failed: wait out a second instead of hammering the login limit.
      sleep(1);
      return;
    }
  }
  const list = call('GET', '/api/demo/matches', 'matches');
  if (list.status === 401) signedIn = false;
  const matches = Array.isArray(list.body) ? (list.body as MatchView[]) : [];
  const listed = chooseBet(matches, __VU * 31 + __ITER);
  if (listed === null) {
    noUpcoming.add(1);
    return;
  }
  // Open the event: the page a click on the list shows, and the price a bet must repeat.
  const opened = call(
    'GET',
    `/api/demo/match?matchId=${encodeURIComponent(listed.matchId)}`,
    'event',
  );
  const choice: BetChoice | null =
    opened.status === 200 && opened.body !== null ? chooseBet([opened.body as MatchView], 0) : null;
  if (choice === null) return;

  const key = `${String(__VU)}-${String(__ITER)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const bet = call('POST', '/api/wallet/bet', 'bet', betBody(key.padEnd(16, '0'), choice));
  if (bet.status === 401) signedIn = false;
  const placed = bet.body as { decision?: string; ticket?: string } | null;
  if (placed?.decision === 'ACCEPTED') betsAccepted.add(1);
  else if (placed?.decision === 'REJECTED') betsRejected.add(1);

  call('GET', '/api/demo/bets?limit=5', 'mybets');
  if (placed?.decision === 'ACCEPTED' && placed.ticket) {
    call('POST', '/api/wallet/settle', 'settle', {
      matchId: choice.matchId,
      tickets: [placed.ticket],
    });
  }
}

export function handleSummary(data: Parameters<typeof summarize>[1]): Record<string, string> {
  return summarize('public-load', data);
}
