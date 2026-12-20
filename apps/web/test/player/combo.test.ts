// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { handleBet, handleSettle, type PlayerDeps } from '../../lib/player/handlers';
import { PLAYER_SESSION_COOKIE, issueSessionToken } from '../../lib/player/session';
import { readTicket } from '../../lib/player/ticket';

// T136, CA-14: an accumulator is priced, refused and settled by the server, leg by leg.
const SECRET = 'k'.repeat(32);
const JWT_SECRET = 'j'.repeat(32);
const STARTS_AT = '2026-12-17T20:00:00.000Z';
const settings = { apiBaseUrl: 'http://api.test', providerApiKey: 'provider-key-123456' };

type Body = Record<string, unknown> | undefined;
let sent: { path: string; body: Body }[] = [];
/** Which home picks win, by match. */
let homeWins: Record<string, boolean> = {};

const matchOf = (matchId: string): Record<string, unknown> => ({
  matchId,
  homeTeam: 'Lions',
  awayTeam: 'Tigers',
  startsAt: STARTS_AT,
  isLive: false,
  phase: 'PRE',
  asOf: '2026-12-17T19:00:00.000Z',
  markets: [
    {
      market: 'match_winner',
      isLive: false,
      isSuspended: false,
      selections: [{ selectionId: 'home', label: 'home', odds: '2.00' }],
    },
  ],
});

const balance = {
  playerId: 'player1',
  currency: 'USD',
  total: '1000.00',
  held: '0.00',
  available: '1000.00',
};

function answer(url: URL, body: Body): Response {
  const results = /^\/v1\/demo\/matches\/([^/]+)\/results$/.exec(url.pathname);
  if (results) {
    const matchId = results[1] ?? '';
    return Response.json({
      matchId,
      outcomes: [
        { market: 'match_winner', selectionId: 'home', isWinning: homeWins[matchId] === true },
      ],
    });
  }
  if (url.pathname.endsWith('/auth')) return Response.json({ tokenVersion: 0, isRevoked: false });
  if (url.pathname.endsWith('/wallet')) return Response.json(balance);
  if (url.pathname.endsWith('/bets')) return Response.json([]);
  if (url.pathname === '/v1/demo/match') {
    return Response.json(matchOf(url.searchParams.get('matchId') ?? ''));
  }
  const common = { reserveId: body?.['reserveId'], balance, idempotentReplay: false };
  if (url.pathname === '/v1/wallet/reserve') {
    return Response.json({
      ...common,
      decisionId: '0b0f1e0a-1c3b-4d5e-8f70-123456789abc',
      decision: 'ACCEPTED',
      reasonCodes: [],
      riskLevel: 'LOW',
      ruleSetVersion: 1,
      decidedAt: STARTS_AT,
    });
  }
  return Response.json({
    ...common,
    operation: url.pathname.endsWith('debit') ? 'DEBIT' : 'SETTLE',
    outcome: 'APPLIED',
    betState: url.pathname.endsWith('debit') ? 'DEBITED' : 'SETTLED',
    processedAt: STARTS_AT,
  });
}

const deps: PlayerDeps = {
  settings,
  secret: SECRET,
  jwtSecret: JWT_SECRET,
  fetchImpl: ((input: string, init?: RequestInit) => {
    const url = new URL(input);
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Body) : undefined;
    sent.push({ path: url.pathname, body });
    return Promise.resolve(answer(url, body));
  }) as typeof fetch,
};

async function post(path: string, body: unknown): Promise<Request> {
  const token = await issueSessionToken('player1', 0, JWT_SECRET);
  return new Request(`http://web.test${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie: `${PLAYER_SESSION_COOKIE}=${token}`,
    },
    body: JSON.stringify(body),
  });
}

const pick = (eventId: string, over: Record<string, string> = {}): Record<string, string> => ({
  eventId,
  market: 'match_winner',
  selectionId: 'home',
  odds: '2.00',
  startsAt: STARTS_AT,
  ...over,
});

async function bet(picks: Record<string, string>[], matchId = 'LM-01'): Promise<Response> {
  const body = { key: 'attempt-0000000000000001', matchId, stake: '10.00', picks };
  return handleBet(await post('/api/wallet/bet', body), deps);
}

const reserves = (): Body[] =>
  sent.filter((item) => item.path === '/v1/wallet/reserve').map((item) => item.body);

beforeEach(() => {
  sent = [];
  homeWins = { 'LM-01': true, 'LM-02': true, 'LM-03': true };
});

describe('BFF: placing an accumulator', () => {
  it('reserves one bet with a selection per match and a payout from the server odds', async () => {
    const response = await bet([pick('LM-01'), pick('LM-02'), pick('LM-03')]);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      decision: 'ACCEPTED',
      potentialPayout: '80.00',
    });
    expect(reserves()).toHaveLength(1);
    expect(reserves()[0]).toMatchObject({
      stake: '10.00',
      potentialPayout: '80.00',
      selections: [{ eventId: 'LM-01' }, { eventId: 'LM-02' }, { eventId: 'LM-03' }],
    });
  });

  it.each([
    ['two legs of one match', [pick('LM-01'), pick('LM-01', { market: 'total_goals' })]],
    ['the same leg twice', [pick('LM-01'), pick('LM-01')]],
    ['a match outside the catalogue', [pick('LM-01'), pick('lm-02')]],
    ['a first leg that is not the named match', [pick('LM-02'), pick('LM-03')]],
    ['four legs', ['LM-01', 'LM-02', 'LM-03', 'LM-04'].map((id) => pick(id))],
  ])('refuses %s and reserves nothing', async (_name, picks) => {
    const response = await bet(picks);
    expect(response.status).toBe(400);
    expect(reserves()).toEqual([]);
  });

  it.each([
    [{ odds: '9.00' }, 'ODDS_CHANGED'],
    [{ startsAt: '2026-12-16T20:00:00.000Z' }, 'MARKET_SUSPENDED'],
    [{ selectionId: 'gone' }, 'MARKET_SUSPENDED'],
  ])('refuses the whole bet when the second leg has %j', async (over, reason) => {
    const response = await bet([pick('LM-01'), pick('LM-02', over)]);
    expect(await response.json()).toMatchObject({
      decision: 'REJECTED',
      reasonCodes: [reason],
    });
    expect(reserves()).toEqual([]);
  });
});

describe('BFF: settling an accumulator', () => {
  async function placeAndSettle(): Promise<Response> {
    const placed = (await (await bet([pick('LM-01'), pick('LM-02')])).json()) as {
      ticket: string;
    };
    expect(readTicket(placed.ticket, SECRET)?.picks.map((item) => item.eventId)).toEqual([
      'LM-01',
      'LM-02',
    ]);
    const request = { matchId: 'LM-01', tickets: [placed.ticket] };
    return handleSettle(await post('/api/wallet/settle', request), deps);
  }

  it('pays when every leg wins', async () => {
    const response = await placeAndSettle();
    expect(await response.json()).toMatchObject({
      settled: [{ result: 'WON', payout: '40.00' }],
    });
  });

  it('loses when one leg loses, even if another match wins the same selection', async () => {
    homeWins = { 'LM-01': true, 'LM-02': false };
    const response = await placeAndSettle();
    expect(await response.json()).toMatchObject({
      settled: [{ result: 'LOST', payout: '0.00' }],
    });
    const asked = sent.map((item) => item.path).filter((path) => path.endsWith('/results'));
    expect(asked).toEqual(['/v1/demo/matches/LM-01/results', '/v1/demo/matches/LM-02/results']);
  });
});
