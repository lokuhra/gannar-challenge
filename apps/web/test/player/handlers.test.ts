// @vitest-environment node
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { betOutcome } from '../../lib/player/bet-outcome';
import {
  handleBet,
  handleBets,
  handleMatch,
  handleMatches,
  handleSettle,
  handleWallet,
  type PlayerDeps,
} from '../../lib/player/handlers';
import { PLAYER_SESSION_COOKIE, issueSessionToken } from '../../lib/player/session';
import { issueTicket, readTicket } from '../../lib/player/ticket';

const SECRET = 'k'.repeat(32);
const JWT_SECRET = 'j'.repeat(32);
const settings = { apiBaseUrl: 'http://api.test', providerApiKey: 'provider-key-123456' };
const match = {
  matchId: 'LM-01',
  homeTeam: 'Lions',
  awayTeam: 'Tigers',
  startsAt: '2026-12-17T20:00:00.000Z',
  isLive: false,
  markets: [
    {
      market: 'match_winner',
      isLive: false,
      selections: [
        { selectionId: 'home', label: 'home', odds: '2.30' },
        { selectionId: 'away', label: 'away', odds: '3.00' },
      ],
    },
    {
      market: 'total_goals',
      isLive: true,
      selections: [{ selectionId: 'over', label: 'over', odds: '4.00' }],
    },
  ],
};

function balance(playerId: string, total = '1000.00'): Record<string, string> {
  return { playerId, currency: 'USD', total, held: '0.00', available: total };
}

interface Sent {
  method: string;
  path: string;
  body: Record<string, unknown> | undefined;
  providerKey: string | null;
}

let sent: Sent[] = [];
let reserveDecision = 'ACCEPTED';

type Body = Record<string, unknown> | undefined;

function reserved(body: Body, playerId: string): Response {
  return Response.json({
    reserveId: body?.['reserveId'],
    decisionId: '0b0f1e0a-1c3b-4d5e-8f70-123456789abc',
    decision: reserveDecision,
    reasonCodes: reserveDecision === 'REJECTED' ? ['STAKE_ABOVE_MAX'] : [],
    riskLevel: 'LOW',
    ruleSetVersion: 1,
    balance: balance(playerId),
    idempotentReplay: false,
    decidedAt: '2026-12-17T10:00:00.000Z',
  });
}

function applied(body: Body, playerId: string, kind: 'DEBIT' | 'SETTLE'): Response {
  return Response.json({
    reserveId: body?.['reserveId'],
    operation: kind,
    outcome: 'APPLIED',
    betState: kind === 'DEBIT' ? 'DEBITED' : 'SETTLED',
    balance: balance(playerId, '990.00'),
    idempotentReplay: false,
    processedAt: '2026-12-17T10:00:01.000Z',
  });
}

const BET = {
  reserveId: 'W-1',
  state: 'SETTLED',
  currency: 'USD',
  stake: '10.00',
  potentialPayout: '23.00',
  payout: '23.00',
  settleResult: 'WON',
  selections: [{ eventId: 'LM-01', market: 'match_winner', odds: '2.30', isLive: false }],
  createdAt: '2026-12-17T10:00:00.000Z',
};

const RESULTS = {
  matchId: 'LM-01',
  outcomes: [
    { market: 'match_winner', selectionId: 'home', isWinning: true },
    { market: 'match_winner', selectionId: 'away', isWinning: false },
    { market: 'total_goals', selectionId: 'over', isWinning: true },
  ],
};

function answer(pathname: string, body: Body): Response {
  const playerId = typeof body?.['playerId'] === 'string' ? body['playerId'] : 'web-x';
  const wallet = /^\/v1\/demo\/players\/([^/]+)\/wallet$/.exec(pathname);
  if (wallet) return Response.json(balance(wallet[1] ?? ''));
  if (/^\/v1\/demo\/players\/[^/]+\/bets$/.test(pathname)) return Response.json([BET]);
  switch (pathname) {
    case '/v1/demo/match':
      return Response.json(match);
    case '/v1/demo/matches':
      return Response.json([match]);
    case '/v1/demo/matches/M-0123456789ab/results':
      return Response.json({
        matchId: 'M-0123456789ab',
        outcomes: [{ market: 'total_goals', selectionId: 'total_goals.under', isWinning: true }],
      });
    case '/v1/demo/matches/LM-01/results':
      return Response.json(RESULTS);
    case '/v1/wallet/reserve':
      return reserved(body, playerId);
    case '/v1/wallet/debit':
      return applied(body, playerId, 'DEBIT');
    case '/v1/wallet/settle':
      return applied(body, playerId, 'SETTLE');
    default:
      return Response.json({ code: 'NOT_FOUND', message: 'x', requestId: 'r' }, { status: 404 });
  }
}

/** A fake API: answers by path and records what the BFF sent. */
const fakeApi: typeof fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  // The session check (token version) is covered in auth.test.ts; it is not part of the business calls below.
  if (/^\/v1\/demo\/players\/[^/]+\/auth$/.test(url.pathname)) {
    return Promise.resolve(Response.json({ tokenVersion: 0, isRevoked: false }));
  }
  const body: Body =
    typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
  sent.push({
    method: init?.method ?? 'GET',
    path: `${url.pathname}${url.search}`,
    body,
    providerKey: new Headers(init?.headers).get('x-provider-key'),
  });
  return Promise.resolve(answer(url.pathname, body));
};

const deps: PlayerDeps = { settings, secret: SECRET, jwtSecret: JWT_SECRET, fetchImpl: fakeApi };

const tokens = new Map<string, string>();
beforeAll(async () => {
  for (const playerId of ['web-abc', 'web-victim']) {
    tokens.set(playerId, await issueSessionToken(playerId, 0, JWT_SECRET));
  }
});

function sessionValue(playerId: string): string {
  return tokens.get(playerId) ?? '';
}

function request(path: string, playerId: string | null, body?: unknown): Request {
  const headers = new Headers({ 'content-type': 'application/json' });
  if (playerId !== null)
    headers.set('cookie', `${PLAYER_SESSION_COOKIE}=${sessionValue(playerId)}`);
  return new Request(`http://web.test${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

beforeEach(() => {
  sent = [];
  reserveDecision = 'ACCEPTED';
});

describe('wallet', () => {
  it("reads only the session player's wallet; no session is 401", async () => {
    const response = await handleWallet(request('/api/demo/wallet', 'web-abc'), deps);
    expect(((await response.json()) as { playerId: string }).playerId).toBe('web-abc');
    expect((await handleWallet(request('/api/demo/wallet', null), deps)).status).toBe(401);
    expect(sent.map((call) => call.path)).toEqual(['/v1/demo/players/web-abc/wallet']);
  });
});

describe('match by id (T48): the event page reloads the same match', () => {
  it('forwards a valid matchId, so the id derives the same match', async () => {
    const response = await handleMatch(request('/api/demo/match?matchId=LM-01', null), deps);
    expect(response.status).toBe(200);
    expect(sent.map((call) => call.path)).toEqual(['/v1/demo/match?matchId=LM-01']);
  });

  it('without an id it asks for a new match, and an invalid id is refused', async () => {
    await handleMatch(request('/api/demo/match', null), deps);
    expect(sent.map((call) => call.path)).toEqual(['/v1/demo/match']);
    sent = [];
    const bad = await handleMatch(request('/api/demo/match?matchId=../x', null), deps);
    expect(bad.status).toBe(400);
    expect(sent).toEqual([]);
  });
});

const slip = {
  matchId: 'LM-01',
  stake: '10.00',
  picks: [{ market: 'match_winner', selectionId: 'home', odds: '2.30' }],
};

describe('bet', () => {
  it("reserves for the session player with the match's odds and payout, then debits, and signs a ticket", async () => {
    const response = await handleBet(request('/api/wallet/bet', 'web-abc', slip), deps);
    const body = (await response.json()) as {
      decision: string;
      ticket: string;
      potentialPayout: string;
    };
    expect(body).toMatchObject({ decision: 'ACCEPTED', potentialPayout: '23.00' });
    expect(sent.map((call) => call.path)).toEqual([
      '/v1/demo/match?matchId=LM-01&playerId=web-abc',
      '/v1/wallet/reserve',
      '/v1/wallet/debit',
    ]);
    const reserve = sent[1]?.body;
    expect(reserve).toMatchObject({
      playerId: 'web-abc',
      stake: '10.00',
      potentialPayout: '23.00',
      selections: [
        {
          eventId: 'LM-01',
          market: 'match_winner',
          odds: '2.30',
          isLive: false,
          selectionId: 'home',
        },
      ],
    });
    expect(sent[2]?.body).toEqual({
      reserveId: reserve?.['reserveId'],
      playerId: 'web-abc',
      amount: '10.00',
    });
    expect(sent.every((call) => call.providerKey === settings.providerApiKey)).toBe(true);
    expect(readTicket(body.ticket, SECRET)).toMatchObject({
      playerId: 'web-abc',
      matchId: 'LM-01',
      potentialPayout: '23.00',
      reserveId: reserve?.['reserveId'],
    });
  });
});

describe('bet: rejections and refusals', () => {
  it('never debits a rejected bet', async () => {
    reserveDecision = 'REJECTED';
    const response = await handleBet(request('/api/wallet/bet', 'web-abc', slip), deps);
    expect(await response.json()).toMatchObject({
      decision: 'REJECTED',
      reasonCodes: ['STAKE_ABOVE_MAX'],
    });
    expect(sent.map((call) => call.path)).not.toContain('/v1/wallet/debit');
  });

  it('refuses a body that names a player, odds or a payout, an unknown pick, or no session', async () => {
    for (const body of [
      { ...slip, playerId: 'web-victim' },
      { ...slip, odds: '1000.00' },
      { ...slip, potentialPayout: '999999.00' },
      { ...slip, picks: [{ market: 'match_winner', selectionId: 'home' }] },
      {
        ...slip,
        picks: [slip.picks[0], { market: 'match_winner', selectionId: 'away', odds: '3.00' }],
      },
      {
        ...slip,
        picks: [slip.picks[0], { market: 'total_goals', selectionId: 'over', odds: '1.90' }],
      },
      { ...slip, matchId: 'M-0123456789ab' },
      { ...slip, matchId: 'LM-99' },
      { ...slip, matchId: 'lm-01' },
    ]) {
      expect((await handleBet(request('/api/wallet/bet', 'web-abc', body), deps)).status).toBe(400);
    }
    expect((await handleBet(request('/api/wallet/bet', null, slip), deps)).status).toBe(401);
    expect(sent.map((call) => call.path)).not.toContain('/v1/wallet/reserve');
  });
});

// T68, CA-11: the price the player saw travels with the pick; the BFF refuses instead of placing at another one.
describe('bet: a pick that is gone or moved', () => {
  const place = (pick: Record<string, string>): Promise<Response> =>
    handleBet(request('/api/wallet/bet', 'web-abc', { ...slip, picks: [pick] }), deps);

  it.each([
    ['a selection the match no longer offers', { selectionId: 'nobody' }, 'MARKET_SUSPENDED'],
    ['a market the match no longer offers', { market: 'total_goals_9_5' }, 'MARKET_SUSPENDED'],
    ['a price other than the one on offer', { odds: '2.40' }, 'ODDS_CHANGED'],
  ])('rejects %s, with nothing reserved or debited', async (_name, change, reason) => {
    const response = await place({ ...slip.picks[0], ...change });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      decision: 'REJECTED',
      reasonCodes: [reason],
      balance: { playerId: 'web-abc' },
    });
    expect(sent.map((call) => call.path)).not.toContain('/v1/wallet/reserve');
    expect(sent.map((call) => call.path)).not.toContain('/v1/wallet/debit');
  });
});

describe('settle', () => {
  const ticketOf = (playerId: string, matchId = 'LM-01', selectionId = 'home'): string =>
    issueTicket(
      {
        reserveId: `W-${selectionId}`,
        playerId,
        matchId,
        stake: '10.00',
        potentialPayout: '23.00',
        picks: [{ market: 'match_winner', selectionId }],
      },
      SECRET,
    );

  it('settles each ticket from the match results: WON pays the signed payout, LOST pays 0.00', async () => {
    const response = await handleSettle(
      request('/api/wallet/settle', 'web-abc', {
        matchId: 'LM-01',
        tickets: [ticketOf('web-abc'), ticketOf('web-abc', 'LM-01', 'away')],
      }),
      deps,
    );
    expect(response.status).toBe(200);
    const settles = sent
      .filter((call) => call.path === '/v1/wallet/settle')
      .map((call) => call.body);
    expect(settles).toEqual([
      { reserveId: 'W-home', playerId: 'web-abc', result: 'WON', payout: '23.00' },
      { reserveId: 'W-away', playerId: 'web-abc', result: 'LOST', payout: '0.00' },
    ]);
  });
});

describe('settle: the answer holds only the bettor own outcomes (T47a C1, T47b N1)', () => {
  it('never returns the outcomes of selections the player did not bet on, and names the bet, never a time', async () => {
    const ticket = issueTicket(
      {
        reserveId: 'W-home',
        playerId: 'web-abc',
        matchId: 'LM-01',
        stake: '10.00',
        potentialPayout: '23.00',
        picks: [{ market: 'match_winner', selectionId: 'home' }],
      },
      SECRET,
    );
    const response = await handleSettle(
      request('/api/wallet/settle', 'web-abc', { matchId: 'LM-01', tickets: [ticket] }),
      deps,
    );
    const body = (await response.json()) as { results: { outcomes: unknown[] } };
    expect(body.results.outcomes).toEqual([
      { market: 'match_winner', selectionId: 'home', isWinning: true },
    ]);
    const asked = sent.find((call) => call.path === '/v1/demo/matches/LM-01/results');
    expect(asked?.body).toEqual({ playerId: 'web-abc', reserveId: 'W-home' });
  });
});

describe('tickets of earlier versions (T47c)', () => {
  it('accepts a ticket of T47a that carries a moment, ignores it, and still names only the bet', async () => {
    const withMoment = issueTicket(
      {
        reserveId: 'W-home',
        playerId: 'web-abc',
        matchId: 'LM-01',
        stake: '10.00',
        potentialPayout: '23.00',
        picks: [{ market: 'match_winner', selectionId: 'home' }],
        placedAt: '2026-12-17T10:00:00.000Z',
      },
      SECRET,
    );
    const response = await handleSettle(
      request('/api/wallet/settle', 'web-abc', { matchId: 'LM-01', tickets: [withMoment] }),
      deps,
    );
    expect(response.status).toBe(200);
    const asked = sent.find((call) => call.path === '/v1/demo/matches/LM-01/results');
    expect(asked?.body).toEqual({ playerId: 'web-abc', reserveId: 'W-home' });
  });

  it('settles a ticket of 18de93a (a minted match, old market names) through the same path', async () => {
    const old = issueTicket(
      {
        reserveId: 'B-old',
        playerId: 'web-abc',
        matchId: 'M-0123456789ab',
        stake: '10.00',
        potentialPayout: '23.00',
        picks: [{ market: 'total_goals', selectionId: 'total_goals.under' }],
      },
      SECRET,
    );
    const response = await handleSettle(
      request('/api/wallet/settle', 'web-abc', { matchId: 'M-0123456789ab', tickets: [old] }),
      deps,
    );
    expect(response.status).toBe(200);
    const asked = sent.find((call) => call.path === '/v1/demo/matches/M-0123456789ab/results');
    expect(asked?.body).toEqual({ playerId: 'web-abc', reserveId: 'B-old' });
  });
});

describe('the view of the match is the player own (T47b N2)', () => {
  it('passes the session player to the API on the match and the list, and none without a session', async () => {
    await handleMatch(request('/api/demo/match?matchId=LM-01', 'web-abc'), deps);
    await handleMatches(request('/api/demo/matches', 'web-abc'), deps);
    await handleMatches(request('/api/demo/matches', null), deps);
    expect(sent.map((call) => call.path)).toEqual([
      '/v1/demo/match?matchId=LM-01&playerId=web-abc',
      '/v1/demo/matches?playerId=web-abc',
      '/v1/demo/matches',
    ]);
  });
});

describe('match ids: only the catalogue (T47a M4)', () => {
  it('refuses made-up ids on the match route, and accepts the catalogue ones', async () => {
    for (const id of ['M-0123456789ab', 'LM-25', 'lm-01', 'E-1']) {
      const response = await handleMatch(request(`/api/demo/match?matchId=${id}`, null), deps);
      expect(response.status, id).toBe(400);
    }
    expect(sent).toEqual([]);
  });
});

describe('catalogue list (T47a)', () => {
  it('lists the catalogue without a session and asks the API only for the catalogue route', async () => {
    const response = await handleMatches(request('/api/demo/matches', null), deps);
    expect(response.status).toBe(200);
    expect(sent.map((call) => call.path)).toEqual(['/v1/demo/matches']);
    expect(response.headers.get('set-cookie')).toBeNull();
  });
});

describe('settle: refusals', () => {
  const ticketOf = (playerId: string, matchId: string): string =>
    issueTicket(
      {
        reserveId: 'W-home',
        playerId,
        matchId,
        stake: '10.00',
        potentialPayout: '23.00',
        picks: [{ market: 'match_winner', selectionId: 'home' }],
      },
      SECRET,
    );

  it("refuses another player's ticket, another match's ticket, a forged ticket or no session", async () => {
    const attempts = [
      { matchId: 'LM-01', tickets: [ticketOf('web-victim', 'LM-01')] },
      { matchId: 'LM-01', tickets: [ticketOf('web-abc', 'LM-02')] },
      { matchId: 'LM-01', tickets: ['eyJ9.forged'] },
    ];
    for (const body of attempts) {
      expect(
        (await handleSettle(request('/api/wallet/settle', 'web-abc', body), deps)).status,
      ).toBe(403);
    }
    const noSession = request('/api/wallet/settle', null, attempts[0]);
    expect((await handleSettle(noSession, deps)).status).toBe(401);
    const withResult = { matchId: 'LM-01', tickets: [ticketOf('web-abc', 'LM-01')], result: 'WON' };
    expect(
      (await handleSettle(request('/api/wallet/settle', 'web-abc', withResult), deps)).status,
    ).toBe(400);
    expect(sent).toEqual([]);
  });
});

describe('betOutcome', () => {
  const results = {
    matchId: 'LM-01',
    outcomes: [
      { market: 'match_winner', selectionId: 'home', isWinning: true },
      { market: 'total_goals', selectionId: 'over', isWinning: false },
    ],
  };

  it('wins only when every pick is a winning selection', () => {
    expect(betOutcome([{ market: 'match_winner', selectionId: 'home' }], '23.00', results)).toEqual(
      {
        result: 'WON',
        payout: '23.00',
      },
    );
    const parlay = [
      { market: 'match_winner', selectionId: 'home' },
      { market: 'total_goals', selectionId: 'over' },
    ];
    expect(betOutcome(parlay, '92.00', results)).toEqual({ result: 'LOST', payout: '0.00' });
  });
});

describe('latest bets (T41b)', () => {
  it("lists only the session player's latest bets, asking the API for that one player", async () => {
    const response = await handleBets(request('/api/demo/bets?limit=3', 'web-abc'), deps);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([BET]);
    expect(sent.map((call) => call.path)).toEqual(['/v1/demo/players/web-abc/bets?limit=3']);
    expect(sent[0]?.providerKey).toBe(settings.providerApiKey);
  });

  it('defaults and clamps the limit, and needs a session', async () => {
    await handleBets(request('/api/demo/bets', 'web-abc'), deps);
    await handleBets(request('/api/demo/bets?limit=999', 'web-abc'), deps);
    await handleBets(request('/api/demo/bets?limit=x', 'web-abc'), deps);
    expect(sent.map((call) => call.path)).toEqual([
      '/v1/demo/players/web-abc/bets?limit=5',
      '/v1/demo/players/web-abc/bets?limit=20',
      '/v1/demo/players/web-abc/bets?limit=5',
    ]);
    expect((await handleBets(request('/api/demo/bets', null), deps)).status).toBe(401);
  });
});
