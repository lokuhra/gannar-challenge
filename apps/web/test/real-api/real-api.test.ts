// @vitest-environment node
import { BalanceSchema, formatMoney, parseMoney, type DemoMatch, type Selection } from 'contracts';
import { createHttpTransport, FULL_CHAOS, runSimulation, withDefaults } from 'simulator';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PlaceBetResponseSchema, type PlaceBetRequest } from '../../features/betting/bff-schemas';
import { potentialPayout } from '../../features/betting/slip-math';
import type { PlaceBetInput } from '../../features/betting/place-bet';
import { PROVIDER_KEY, startRealApi, type RealApi } from './real-api-stack';

let api: RealApi;
const WEB = 'http://web.test';

beforeAll(async () => {
  api = await startRealApi();
  process.env['API_BASE_URL'] = api.baseUrl;
  process.env['PROVIDER_API_KEY'] = PROVIDER_KEY;
}, 120_000);

afterAll(async () => {
  vi.unstubAllGlobals();
  await api.stop();
}, 60_000);

describe('simulator over HTTP against the real API (T25 + T05 + T08)', () => {
  it('ends a chaos run with zero reconciliation mismatches', async () => {
    const { transport, close } = createHttpTransport({
      baseUrl: api.baseUrl,
      providerKey: PROVIDER_KEY,
    });
    try {
      const report = await runSimulation(
        withDefaults({
          seed: 11,
          ratePerSecond: 30,
          durationMs: 3000,
          players: 15,
          chaos: { ...FULL_CHAOS, resendDelayMs: 100 },
        }),
        { transport },
      );
      // Not vacuous: bets were accepted, duplicates replayed, and no request failed server-side.
      expect(report.summary.accepted).toBeGreaterThan(20);
      expect(report.summary.replays).toBeGreaterThan(0);
      expect(Object.keys(report.summary.errors).filter((key) => /^[05]/.test(key))).toEqual([]);
      expect(report.reconciliation.clientChecked).toBeGreaterThan(0);
      expect(report.reconciliation.clientSkipped).toBe(0);
      expect(report.reconciliation.clientMismatches).toBe(0);
      const server = await api.reconcile();
      expect(server).toMatchObject({ status: 'OK', mismatches: 0, negativeBalances: 0 });
    } finally {
      await close();
    }
  }, 60_000);
});

/** Routes the player front's relative `/api/...` calls to the real BFF route handlers. */
async function bff(path: string, init?: RequestInit): Promise<Response> {
  const url = new URL(path, WEB);
  const request = new Request(url, init);
  const [, area = '', ...rest] = url.pathname.split('/').filter(Boolean);
  if (area === 'wallet') {
    const route = await import('../../app/api/wallet/[action]/route');
    return route.POST(request, { params: Promise.resolve({ action: rest[0] ?? '' }) });
  }
  if (area === 'player') {
    const route = await import('../../app/api/player/[action]/route');
    const handler = request.method === 'GET' ? route.GET : route.POST;
    return handler(request, { params: Promise.resolve({ action: rest[0] ?? '' }) });
  }
  const route = await import('../../app/api/demo/[...path]/route');
  return route.GET(request, { params: Promise.resolve({ path: rest }) });
}

/** A browser tab: same-origin fetches that keep the cookies the BFF sets (one demo player per jar). */
function browserJar(): (path: string, init?: RequestInit) => Promise<Response> {
  const cookies = new Map<string, string>();
  return async (path, init) => {
    const headers = new Headers(init?.headers);
    if (!headers.has('sec-fetch-site')) headers.set('sec-fetch-site', 'same-origin');
    if (cookies.size > 0) {
      headers.set('cookie', [...cookies].map(([name, value]) => `${name}=${value}`).join('; '));
    }
    const response = await bff(path, { ...init, headers });
    for (const line of response.headers.getSetCookie()) {
      const [pair = ''] = line.split(';');
      const separator = pair.indexOf('=');
      cookies.set(pair.slice(0, separator), pair.slice(separator + 1));
    }
    return response;
  };
}

function routeApiCallsThroughTheBff(): void {
  const realFetch = globalThis.fetch;
  const tab = browserJar();
  vi.stubGlobal('fetch', (input: string | URL | Request, init?: RequestInit) =>
    typeof input === 'string' && input.startsWith('/api/')
      ? tab(input, init)
      : realFetch(input, init),
  );
}

/** A fresh catalogue match per flow: settling one closes it for the rest of its instance (D134). */
let catalogueCursor = 0;
function nextCatalogueId(): string {
  catalogueCursor += 1;
  return `LM-${String(catalogueCursor).padStart(2, '0')}`;
}

/** The schedule follows the wall clock (T67): skip fixtures already kicked off or finished. */
async function nextUpcomingMatch(load: (id: string) => Promise<DemoMatch>): Promise<DemoMatch> {
  for (let attempt = 0; attempt < 144; attempt += 1) {
    const match = await load(nextCatalogueId());
    if (match.phase === 'PRE' && match.markets.length > 0) return match;
  }
  throw new Error('no upcoming match in the catalogue');
}

function betOn(match: DemoMatch, stake: string): PlaceBetInput {
  const market = match.markets[0];
  const pick = market?.selections[0];
  if (!market || !pick) throw new Error('match without markets');
  return {
    key: crypto.randomUUID(),
    matchId: match.matchId,
    stake,
    selections: [
      {
        eventId: match.matchId,
        market: market.market,
        selectionId: pick.selectionId,
        label: pick.label,
        odds: pick.odds,
        isLive: market.isLive,
        startsAt: match.startsAt,
      },
    ],
  };
}

describe('player front BFF flow against the real API (T24 + T05 + T08, T55 login)', () => {
  it('session -> bet -> finish match -> settle keeps the wallet reconciled', async () => {
    routeApiCallsThroughTheBff();
    const { bettingApi } = await import('../../features/betting/betting-api');
    const { placeBet } = await import('../../features/betting/place-bet');
    const { settleOpenBets } = await import('../../features/betting/settle-match');
    const { playerAuthApi } = await import('../../features/player-auth/player-auth-api');
    // No session yet: the fixed demo account logs in (T55) and `me` then answers the same player.
    expect(await playerAuthApi.me()).toBeNull();
    const player = await playerAuthApi.login({ username: 'player1', password: 'player-demo' });
    expect(player.balance.total).toBe('1000.00');
    expect((await playerAuthApi.me())?.displayName).toBe('player1');
    const match = await nextUpcomingMatch((id) => bettingApi.getMatch(id));

    const input = betOn(match, '10.00');
    const placed = await placeBet(input);
    expect(placed).toMatchObject({ kind: 'accepted' });
    if (placed.kind !== 'accepted') return;
    expect(placed.balance.total).toBe('990.00');

    const pick = input.selections[0];
    if (!pick) throw new Error('no selection');
    const settled = await settleOpenBets(match.matchId, [
      {
        reserveId: placed.reserveId,
        matchId: match.matchId,
        stake: '10.00',
        potentialPayout: placed.potentialPayout,
        ticket: placed.ticket,
        selections: [
          {
            market: pick.market,
            selectionId: pick.selectionId,
            label: pick.label,
            odds: pick.odds,
          },
        ],
      },
    ]);
    expect(settled).not.toBeNull();
    const wallet = await bettingApi.getWallet();
    expect(wallet.held).toBe('0.00');
    // The server decided the result from the match results: WON adds the potential payout, LOST nothing.
    const isWon = settled?.results.outcomes.some(
      (outcome) =>
        outcome.market === pick.market &&
        outcome.selectionId === pick.selectionId &&
        outcome.isWinning,
    );
    const expected =
      isWon === true
        ? formatMoney(parseMoney('990.00') + parseMoney(placed.potentialPayout))
        : '990.00';
    expect(wallet.total).toBe(expected);
    expect(await api.reconcile()).toMatchObject({ status: 'OK', mismatches: 0 });

    // C1 (T47a): the answer holds only the outcome of what the player bet on, and the settled match
    // is closed: a second bet on it is rejected by the wallet, whatever the stake.
    expect(settled?.results.outcomes).toHaveLength(1);
    const closed = await placeBet(betOn(match, '1.00'));
    expect(closed).toMatchObject({ kind: 'rejected', reasonCodes: ['EVENT_CLOSED'] });

    // A bet the API rejects never debits: the balance the front shows is the unchanged one.
    const rejected = await placeBet(betOn(match, '100000.00'));
    expect(rejected).toMatchObject({ kind: 'rejected' });
    if (rejected.kind === 'rejected') expect(rejected.balance.total).toBe(wallet.total);
    expect(await api.reconcile()).toMatchObject({ status: 'OK', mismatches: 0 });
  }, 60_000);
});

const VICTIM_ID = 'p-victim-1';
const API_HEADERS = { 'x-provider-key': PROVIDER_KEY, 'content-type': 'application/json' };

/** Calls the API directly with the provider key (the test process plays the trusted server side). */
async function direct(path: string, body?: unknown): Promise<Response> {
  return fetch(`${api.baseUrl}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: API_HEADERS,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

/** A request from a visitor's browser that carries no session: the attacker. */
function fromStranger(path: string, body?: unknown): Promise<Response> {
  return bff(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

/** Names of the attempts that the BFF let through (any status below 400). */
function reachedOf(attempts: [string, Response][]): string[] {
  return attempts
    .filter(([, response]) => response.status < 400)
    .map(([name, response]) => `${name}: ${String(response.status)}`);
}

/** The victim, created on the API with one debited (open) bet of 10.00 out of 500.00. */
async function seedVictimWithOpenBet(): Promise<{ selections: Selection[]; reserveId: string }> {
  const created = await direct('/v1/demo/players', {
    players: [
      {
        playerId: VICTIM_ID,
        displayName: 'Victim',
        openingBalance: '500.00',
        currency: 'USD',
        profile: 'casual',
      },
    ],
  });
  expect(created.status).toBe(201);
  const match = (await (await direct('/v1/demo/match')).json()) as DemoMatch;
  const market = match.markets[0];
  const pick = market?.selections[0];
  if (!market || !pick) throw new Error('match without markets');
  const selections = [
    {
      eventId: match.matchId,
      market: market.market,
      odds: pick.odds,
      isLive: market.isLive,
      selectionId: pick.selectionId,
    },
  ];
  const reserveId = 'V-victim-bet-1';
  const reserved = await direct('/v1/wallet/reserve', {
    reserveId,
    playerId: VICTIM_ID,
    currency: 'USD',
    stake: '10.00',
    potentialPayout: potentialPayout('10.00', [pick.odds]),
    selections,
  });
  expect(reserved.status).toBe(200);
  const debit = await direct('/v1/wallet/debit', {
    reserveId,
    playerId: VICTIM_ID,
    amount: '10.00',
  });
  expect(debit.status).toBe(200);
  return { selections, reserveId };
}

async function strangerAttempts(
  selections: Selection[],
  reserveId: string,
): Promise<[string, Response][]> {
  const minted = {
    players: [
      { playerId: 'p-minted', displayName: 'Minted', openingBalance: '999999.00', currency: 'USD' },
    ],
  };
  const reserve = {
    reserveId: 'V-stranger-1',
    playerId: VICTIM_ID,
    currency: 'USD',
    stake: '20.00',
    potentialPayout: '40.00',
    selections,
  };
  const settle = { reserveId, playerId: VICTIM_ID, result: 'LOST', payout: '0.00' };
  return [
    ['read wallet', await fromStranger(`/api/demo/players/${VICTIM_ID}/wallet`)],
    ['list players', await fromStranger('/api/demo/players')],
    ['mint players', await fromStranger('/api/demo/players', minted)],
    ['reserve', await fromStranger('/api/wallet/reserve', reserve)],
    ['settle', await fromStranger('/api/wallet/settle', settle)],
    ['cancel', await fromStranger('/api/wallet/cancel', { reserveId, playerId: VICTIM_ID })],
  ];
}

// T40b H1 (security review): the BFF attached the provider key to every caller, so any visitor could
// read, bet, settle and cancel for any player and mint players. Each must now be refused.
describe("the BFF never reaches another player's wallet (T40b H1)", () => {
  it('refuses to read, bet, settle, cancel or list for a player that is not the session one', async () => {
    vi.unstubAllGlobals();
    const { selections, reserveId } = await seedVictimWithOpenBet();
    expect(reachedOf(await strangerAttempts(selections, reserveId))).toEqual([]);

    // Nothing moved: the victim keeps the one debited bet, open, and nobody was minted.
    const wallet = BalanceSchema.parse(
      await (await direct(`/v1/demo/players/${VICTIM_ID}/wallet`)).json(),
    );
    expect(wallet).toMatchObject({ total: '490.00', held: '0.00' });
    expect((await direct('/v1/demo/players/p-minted/wallet')).status).toBe(404);
    expect(await api.reconcile()).toMatchObject({ status: 'OK', mismatches: 0 });
  }, 60_000);
});

type Tab = ReturnType<typeof browserJar>;

function postJson(tab: Tab, path: string, body: unknown, site = 'same-origin'): Promise<Response> {
  return tab(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'sec-fetch-site': site },
    body: JSON.stringify(body),
  });
}

/** Logs the tab in as one of the fixed demo accounts and returns its player id. */
async function sessionOf(tab: Tab, username: string): Promise<string> {
  const response = await postJson(tab, '/api/player/login', { username, password: 'player-demo' });
  expect(response.status).toBe(200);
  return ((await response.json()) as { username: string }).username;
}

/** Alice's accepted bet: its match, picks and signed ticket. */
async function aliceBets(alice: Tab): Promise<{ bet: PlaceBetRequest; ticket: string }> {
  const match = await nextUpcomingMatch(
    async (id) => (await (await alice(`/api/demo/match?matchId=${id}`)).json()) as DemoMatch,
  );
  const market = match.markets[0];
  const pick = market?.selections[0];
  if (!market || !pick) throw new Error('match without markets');
  const bet = {
    key: crypto.randomUUID(),
    matchId: match.matchId,
    stake: '10.00',
    picks: [
      {
        market: market.market,
        selectionId: pick.selectionId,
        odds: pick.odds,
        startsAt: match.startsAt,
      },
    ],
  };
  const placed = PlaceBetResponseSchema.parse(
    await (await postJson(alice, '/api/wallet/bet', bet)).json(),
  );
  if (placed.decision !== 'ACCEPTED') throw new Error('the bet of alice was rejected');
  return { bet, ticket: placed.ticket };
}

/** The same ticket with another player and a bigger payout, keeping the original signature. */
function tamper(ticket: string, playerId: string): string {
  const [data = '', signature = ''] = ticket.split('.');
  const edited = JSON.parse(Buffer.from(data, 'base64url').toString()) as Record<string, unknown>;
  edited['playerId'] = playerId;
  edited['potentialPayout'] = '999999.00';
  return `${Buffer.from(JSON.stringify(edited)).toString('base64url')}.${signature}`;
}

describe('a session player stays inside its own wallet (T40b H1, D913)', () => {
  it("cannot name another player, settle or tamper with another's ticket, or write cross-site", async () => {
    vi.unstubAllGlobals();
    const [alice, mallory] = [browserJar(), browserJar()];
    const aliceId = await sessionOf(alice, 'player2');
    const malloryId = await sessionOf(mallory, 'player3');
    expect(malloryId).not.toBe(aliceId);
    const { bet, ticket } = await aliceBets(alice);
    const { matchId } = bet;

    const attempts: [string, Response][] = [
      [
        'bet naming alice',
        await postJson(mallory, '/api/wallet/bet', { ...bet, playerId: aliceId }),
      ],
      [
        "settle alice's ticket",
        await postJson(mallory, '/api/wallet/settle', { matchId, tickets: [ticket] }),
      ],
      [
        'settle a tampered ticket',
        await postJson(mallory, '/api/wallet/settle', {
          matchId,
          tickets: [tamper(ticket, malloryId)],
        }),
      ],
      ['cross-site bet', await postJson(alice, '/api/wallet/bet', bet, 'cross-site')],
    ];
    expect(reachedOf(attempts)).toEqual([]);

    const aliceWallet = BalanceSchema.parse(await (await alice('/api/demo/wallet')).json());
    expect(aliceWallet).toMatchObject({ playerId: aliceId, total: '990.00', held: '0.00' });
    const malloryWallet = BalanceSchema.parse(await (await mallory('/api/demo/wallet')).json());
    expect(malloryWallet).toMatchObject({ playerId: malloryId, total: '1000.00' });
    expect(await api.reconcile()).toMatchObject({ status: 'OK', mismatches: 0 });
  }, 60_000);
});

describe('player login and logout against the real API (T55, D924)', () => {
  const asBrowser = (cookie: string | null, init: RequestInit = {}): RequestInit => ({
    ...init,
    headers: {
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
      ...(cookie === null ? {} : { cookie }),
    },
  });

  it('refuses a wrong password, serves the right one, and a stolen token dies at logout', async () => {
    vi.unstubAllGlobals();
    const body = (password: string): string => JSON.stringify({ username: 'player4', password });
    const wrong = await bff(
      '/api/player/login',
      asBrowser(null, { method: 'POST', body: body('nope') }),
    );
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get('set-cookie')).toBeNull();

    const ok = await bff(
      '/api/player/login',
      asBrowser(null, { method: 'POST', body: body('player-demo') }),
    );
    expect(ok.status).toBe(200);
    const cookie = (ok.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    expect(cookie.startsWith('__Host-player_session=')).toBe(true);
    expect((await bff('/api/demo/wallet', asBrowser(cookie))).status).toBe(200);

    const out = await bff('/api/player/logout', asBrowser(cookie, { method: 'POST', body: '{}' }));
    expect(out.status).toBe(204);
    // The token has not expired, but its version is behind the stored one: every session route says 401.
    for (const path of ['/api/demo/wallet', '/api/demo/bets']) {
      expect((await bff(path, asBrowser(cookie))).status).toBe(401);
    }
    // `me` is the one route that answers a visitor: 200 and nothing about the account (T168).
    const me = await bff('/api/player/me', asBrowser(cookie));
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({ authenticated: false });
    const bet = await bff(
      '/api/wallet/bet',
      asBrowser(cookie, {
        method: 'POST',
        body: JSON.stringify({
          matchId: 'LM-01',
          stake: '1.00',
          picks: [{ market: 'match_winner', selectionId: 'home' }],
        }),
      }),
    );
    expect(bet.status).toBe(401);
    expect(await api.reconcile()).toMatchObject({ status: 'OK', mismatches: 0 });
  }, 60_000);
});
