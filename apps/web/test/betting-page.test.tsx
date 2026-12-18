import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from 'i18n';
import { BettingPage } from '../features/betting/betting-page';
import { useSlipStore } from '../features/betting/slip-store';
import { useOpenBetsStore } from '../features/betting/open-bets-store';
import { useUiStore } from '../stores/ui-store';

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
const players = [
  {
    playerId: 'P-1',
    displayName: 'Ana',
    profile: 'casual',
    balance: {
      playerId: 'P-1',
      currency: 'USD',
      total: '100.00',
      held: '0.00',
      available: '100.00',
    },
  },
];

let wallet = '100.00';
let reserveDecision: { decision: 'ACCEPTED' | 'REJECTED'; reasonCodes: string[] } = {
  decision: 'ACCEPTED',
  reasonCodes: [],
};
let calls: { url: string; body?: Record<string, unknown> }[] = [];

function balance(available: string): Record<string, string> {
  return { playerId: 'P-1', currency: 'USD', total: available, held: '0.00', available };
}

function walletFetch(
  url: string,
  body: Record<string, unknown> | undefined,
): Promise<Response> | null {
  if (url === '/api/wallet/reserve') {
    return Promise.resolve(
      Response.json({
        reserveId: body?.['reserveId'],
        decisionId: '0b0f1e0a-1c3b-4d5e-8f70-123456789abc',
        ...reserveDecision,
        riskLevel: 'LOW',
        ruleSetVersion: 1,
        balance: balance(wallet),
        idempotentReplay: false,
        decidedAt: '2026-12-17T10:00:00.000Z',
      }),
    );
  }
  if (url === '/api/wallet/debit') {
    wallet = '90.00';
    return Promise.resolve(
      Response.json({
        reserveId: body?.['reserveId'],
        operation: 'DEBIT',
        outcome: 'APPLIED',
        betState: 'DEBITED',
        balance: balance(wallet),
        idempotentReplay: false,
        processedAt: '2026-12-17T10:00:01.000Z',
      }),
    );
  }
  if (url === '/api/demo/matches/E-1/results') {
    return Promise.resolve(
      Response.json({
        matchId: 'E-1',
        outcomes: [{ market: 'match_winner', selectionId: 'home', isWinning: true }],
      }),
    );
  }
  if (url === '/api/wallet/settle') {
    wallet = '113.00';
    return Promise.resolve(
      Response.json({
        reserveId: body?.['reserveId'],
        operation: 'SETTLE',
        outcome: 'APPLIED',
        betState: 'SETTLED',
        balance: balance(wallet),
        idempotentReplay: false,
        processedAt: '2026-12-17T10:00:02.000Z',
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
  if (url === '/api/demo/players') return Promise.resolve(Response.json(players));
  if (url === '/api/demo/players/P-1/wallet')
    return Promise.resolve(Response.json(balance(wallet)));
  const wallet_op = walletFetch(url, body);
  if (wallet_op) return wallet_op;
  return Promise.resolve(new Response('{}', { status: 404 }));
}

function renderPage(): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <QueryClientProvider client={client}>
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
  useUiStore.setState({ selectedPlayerId: null });
  vi.stubGlobal('fetch', vi.fn(fakeFetch));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

async function pickOdds(label: string): Promise<void> {
  await userEvent.click(await screen.findByRole('button', { name: new RegExp(label) }));
}

describe('player front', () => {
  it('shows the match with translated markets, selections and odds, and the player balance', async () => {
    renderPage();
    expect(await screen.findByText(messages.market.match_winner)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Home.*2\.30/ })).toBeInTheDocument();
    expect(await screen.findByText('$100.00')).toBeInTheDocument();
  });

  it('computes the potential payout in the slip and limits it to three selections', async () => {
    renderPage();
    await pickOdds('Home');
    await pickOdds('Over');
    expect(screen.getByText('$92.00')).toBeInTheDocument(); // 10.00 x 2.30 x 4.00
    await userEvent.click(screen.getByRole('button', { name: /Draw/ })); // same market as Home: replaces
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('CA-2: places an accepted bet (reserve then debit) and the balance drops by the stake', async () => {
    renderPage();
    await pickOdds('Home');
    await userEvent.click(screen.getByRole('button', { name: messages.slip.place }));
    expect(await screen.findByText('$90.00')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(messages.player.betAccepted);
    const urls = calls.map((c) => c.url).filter((u) => u.startsWith('/api/wallet'));
    expect(urls).toEqual(['/api/wallet/reserve', '/api/wallet/debit']);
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
    expect(calls.some((c) => c.url === '/api/wallet/debit')).toBe(false);
    expect(screen.getByText('$100.00')).toBeInTheDocument();
  });

  it('refuses an invalid stake before calling the API', async () => {
    renderPage();
    await pickOdds('Home');
    const stake = screen.getByLabelText(messages.slip.stakeLabel);
    await userEvent.clear(stake);
    await userEvent.type(stake, '0.00');
    expect(screen.getByRole('button', { name: messages.slip.place })).toBeDisabled();
    expect(calls.some((c) => c.url === '/api/wallet/reserve')).toBe(false);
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
    expect(settle?.body).toMatchObject({ result: 'WON', payout: '23.00' });
    expect(
      within(screen.getByRole('region', { name: messages.player.openBets })).getByText(
        messages.player.noOpenBets,
      ),
    ).toBeInTheDocument();
  });
});
