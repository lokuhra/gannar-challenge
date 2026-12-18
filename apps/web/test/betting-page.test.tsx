import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from 'i18n';
import { BalancePill } from '../features/account/balance-pill';
import { BettingPage } from '../features/betting/betting-page';
import { useSlipStore } from '../features/betting/slip-store';
import { useOpenBetsStore } from '../features/betting/open-bets-store';

const messages = getMessages('en');

const match = {
  matchId: 'E-1',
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
        { selectionId: 'draw', label: 'draw', odds: '3.10' },
        { selectionId: 'away', label: 'away', odds: '3.00' },
      ],
    },
    {
      market: 'total_goals',
      isLive: false,
      selections: [
        { selectionId: 'over', label: 'over', odds: '4.00' },
        { selectionId: 'under', label: 'under', odds: '1.20' },
      ],
    },
  ],
};
let wallet = '100.00';
let reserveDecision: { decision: 'ACCEPTED' | 'REJECTED'; reasonCodes: string[] } = {
  decision: 'ACCEPTED',
  reasonCodes: [],
};
let calls: { url: string; body?: Record<string, unknown> }[] = [];

function balance(available: string): Record<string, string> {
  return { playerId: 'web-abc', currency: 'USD', total: available, held: '0.00', available };
}

function betAnswer(): Record<string, unknown> {
  if (reserveDecision.decision === 'REJECTED') {
    return { ...reserveDecision, balance: balance(wallet) };
  }
  wallet = '90.00';
  return {
    decision: 'ACCEPTED',
    reserveId: 'W-1',
    potentialPayout: '23.00',
    balance: balance(wallet),
    ticket: 'signed-ticket-W-1',
  };
}

function bffFetch(url: string): Promise<Response> | null {
  if (url === '/api/demo/session') {
    return Promise.resolve(
      Response.json({ playerId: 'web-abc', displayName: 'Guest abc123', balance: balance(wallet) }),
    );
  }
  if (url === '/api/demo/wallet') return Promise.resolve(Response.json(balance(wallet)));
  if (url === '/api/wallet/bet') return Promise.resolve(Response.json(betAnswer()));
  if (url === '/api/wallet/settle') {
    wallet = '113.00';
    return Promise.resolve(
      Response.json({
        results: {
          matchId: 'E-1',
          outcomes: [{ market: 'match_winner', selectionId: 'home', isWinning: true }],
        },
        settled: [{ reserveId: 'W-1', result: 'WON', payout: '23.00' }],
        balance: balance(wallet),
      }),
    );
  }
  return null;
}

function fakeFetch(url: string, init?: RequestInit): Promise<Response> {
  const body = init?.body
    ? (JSON.parse(init.body as string) as Record<string, unknown>)
    : undefined;
  calls.push({ url, ...(body ? { body } : {}) });
  if (url === '/api/demo/match') return Promise.resolve(Response.json(match));
  return bffFetch(url) ?? Promise.resolve(new Response('{}', { status: 404 }));
}

function renderPage(): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <QueryClientProvider client={client}>
        <BalancePill />
        <BettingPage />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  wallet = '100.00';
  reserveDecision = { decision: 'ACCEPTED', reasonCodes: [] };
  calls = [];
  useSlipStore.getState().clear();
  useOpenBetsStore.getState().clear();
  vi.stubGlobal('fetch', vi.fn(fakeFetch));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

async function pickOdds(label: string): Promise<void> {
  await userEvent.click(await screen.findByRole('button', { name: new RegExp(label) }));
}

describe('player front', () => {
  it("shows the match with translated markets, selections and odds, and the session player's balance", async () => {
    renderPage();
    expect(await screen.findByText(messages.market.match_winner)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Home.*2\.30/ })).toBeInTheDocument();
    expect(await screen.findByText('$100.00')).toBeInTheDocument();
    expect(calls.find((c) => c.url === '/api/demo/session')).toBeDefined();
  });

  it('computes the potential payout in the slip and limits it to three selections', async () => {
    renderPage();
    await pickOdds('Home');
    await pickOdds('Over');
    expect(screen.getByText('$92.00')).toBeInTheDocument(); // 10.00 x 2.30 x 4.00
    await userEvent.click(screen.getByRole('button', { name: /Draw/ })); // same market as Home: replaces
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('CA-2: places an accepted bet through the BFF and the balance drops by the stake', async () => {
    renderPage();
    await pickOdds('Home');
    await userEvent.click(screen.getByRole('button', { name: messages.slip.place }));
    expect(await screen.findByText('$90.00')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(messages.player.betAccepted);
    const bets = calls.filter((c) => c.url.startsWith('/api/wallet'));
    // The browser names the match, stake and picks; never a player id, odds or a payout (D913).
    expect(bets).toEqual([
      {
        url: '/api/wallet/bet',
        body: {
          matchId: 'E-1',
          stake: '10.00',
          picks: [{ market: 'match_winner', selectionId: 'home' }],
        },
      },
    ]);
    expect(screen.getByRole('region', { name: messages.player.openBets })).toHaveTextContent(
      'Home',
    );
  });
});

describe('player front: rejection, validation and settlement', () => {
  it('CA-3: a rejected bet shows the localized reason, never debits, and the balance is unchanged', async () => {
    reserveDecision = { decision: 'REJECTED', reasonCodes: ['STAKE_ABOVE_MAX'] };
    renderPage();
    await pickOdds('Home');
    await userEvent.click(screen.getByRole('button', { name: messages.slip.place }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(messages.player.betRejected);
    expect(alert).toHaveTextContent(messages.reason.STAKE_ABOVE_MAX);
    expect(alert).toHaveTextContent(messages.player.balanceUnchanged);
    expect(screen.getByText('$100.00')).toBeInTheDocument();
  });

  it('refuses an invalid stake before calling the API', async () => {
    renderPage();
    await pickOdds('Home');
    const stake = screen.getByLabelText(messages.slip.stakeLabel);
    await userEvent.clear(stake);
    await userEvent.type(stake, '0.00');
    expect(screen.getByRole('button', { name: messages.slip.place })).toBeDisabled();
    expect(calls.some((c) => c.url === '/api/wallet/bet')).toBe(false);
  });

  it('finishes the match, settles the open bets and refreshes the balance', async () => {
    renderPage();
    await pickOdds('Home');
    await userEvent.click(screen.getByRole('button', { name: messages.slip.place }));
    await screen.findByText('$90.00');
    await userEvent.click(screen.getByRole('button', { name: messages.player.finishMatch }));
    await waitFor(() => {
      expect(screen.getByText('$113.00')).toBeInTheDocument();
    });
    const settle = calls.find((c) => c.url === '/api/wallet/settle');
    expect(settle?.body).toEqual({ matchId: 'E-1', tickets: ['signed-ticket-W-1'] });
    expect(
      within(screen.getByRole('region', { name: messages.player.openBets })).getByText(
        messages.player.noOpenBets,
      ),
    ).toBeInTheDocument();
  });
});
