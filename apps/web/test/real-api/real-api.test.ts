// @vitest-environment node
import { BalanceSchema, type CreateDemoPlayersRequest, type DemoMatch } from 'contracts';
import { createHttpTransport, FULL_CHAOS, runSimulation, withDefaults } from 'simulator';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PlaceBetInput } from '../../features/betting/place-bet';
import { PROVIDER_KEY, startRealApi, type RealApi } from './real-api-stack';

let api: RealApi;
const WEB = 'http://web.test';
const PLAYER_ID = 'p-real-1';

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
  const route = await import('../../app/api/demo/[...path]/route');
  const handler = request.method === 'GET' ? route.GET : route.POST;
  return handler(request, { params: Promise.resolve({ path: rest }) });
}

function routeApiCallsThroughTheBff(): void {
  const realFetch = globalThis.fetch;
  vi.stubGlobal('fetch', (input: string | URL | Request, init?: RequestInit) =>
    typeof input === 'string' && input.startsWith('/api/')
      ? bff(input, init)
      : realFetch(input, init),
  );
}

async function createPlayer(): Promise<void> {
  const body: CreateDemoPlayersRequest = {
    players: [
      {
        playerId: PLAYER_ID,
        displayName: 'Real API player',
        openingBalance: '500.00',
        currency: 'EUR',
        profile: 'casual',
      },
    ],
  };
  const response = await fetch('/api/demo/players', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  expect(response.status).toBeLessThan(300);
}

function betOn(match: DemoMatch, stake: string): PlaceBetInput {
  const market = match.markets[0];
  const pick = market?.selections[0];
  if (!market || !pick) throw new Error('match without markets');
  return {
    playerId: PLAYER_ID,
    currency: 'EUR',
    stake,
    selections: [
      {
        eventId: match.matchId,
        market: market.market,
        selectionId: pick.selectionId,
        label: pick.label,
        odds: pick.odds,
        isLive: market.isLive,
      },
    ],
  };
}

async function walletTotal(): Promise<{ total: string; held: string }> {
  const response = await fetch(`/api/demo/players/${PLAYER_ID}/wallet`);
  return BalanceSchema.parse(await response.json());
}

describe('player front BFF flow against the real API (T24 + T05 + T08)', () => {
  it('reserve -> debit -> finish match -> settle keeps the wallet reconciled', async () => {
    routeApiCallsThroughTheBff();
    const { bettingApi } = await import('../../features/betting/betting-api');
    const { placeBet } = await import('../../features/betting/place-bet');
    const { settleOpenBets } = await import('../../features/betting/settle-match');
    await createPlayer();
    const match = await bettingApi.getMatch();

    const input = betOn(match, '10.00');
    const placed = await placeBet(input);
    expect(placed).toMatchObject({ kind: 'accepted' });
    if (placed.kind !== 'accepted') return;
    expect(placed.balance.total).toBe('490.00');

    const pick = input.selections[0];
    if (!pick) throw new Error('no selection');
    const results = await settleOpenBets(match.matchId, [
      {
        reserveId: placed.reserveId,
        playerId: PLAYER_ID,
        matchId: match.matchId,
        stake: '10.00',
        potentialPayout: placed.potentialPayout,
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
    expect(results).not.toBeNull();
    const wallet = await walletTotal();
    expect(wallet.held).toBe('0.00');
    // LOST leaves the stake spent; WON adds the potential payout.
    const won = (49_000 + Math.round(Number(placed.potentialPayout) * 100)) / 100;
    expect([won.toFixed(2), '490.00']).toContain(wallet.total);
    expect(await api.reconcile()).toMatchObject({ status: 'OK', mismatches: 0 });

    // A bet the API rejects never debits: the balance the front shows is the unchanged one.
    const rejected = await placeBet(betOn(match, '100000.00'));
    expect(rejected).toMatchObject({ kind: 'rejected' });
    if (rejected.kind === 'rejected') expect(rejected.balance.total).toBe(wallet.total);
    expect(await api.reconcile()).toMatchObject({ status: 'OK', mismatches: 0 });
  }, 60_000);
});
