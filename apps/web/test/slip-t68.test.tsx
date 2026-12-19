import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DemoMatch } from 'contracts';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages, LOCALES } from 'i18n';
import { SlipPanel } from '../features/betting/slip-panel';
import { useSlipStore } from '../features/betting/slip-store';
import { bettingKeys } from '../features/betting/use-betting';
import { liveMatch } from './fixtures/live-match';

// T68, CA-11: a pick the live match no longer offers is shown as such, blocks Place bet and can be removed.
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

const en = getMessages('en');
const balance = {
  playerId: 'player1',
  currency: 'USD',
  total: '1000.00',
  held: '0.00',
  available: '1000.00',
};

let offered: DemoMatch;
let matchReads = 0;

function answer(url: string): Response {
  if (url.startsWith('/api/player/me')) {
    return Response.json({ username: 'player1', balance });
  }
  if (url === '/api/wallet/bet') {
    offered = liveMatch({ markets: repriced('1.95') });
    return Response.json({ decision: 'REJECTED', reasonCodes: ['ODDS_CHANGED'], balance });
  }
  if (url.startsWith('/api/demo/match')) {
    matchReads += 1;
    return Response.json(offered);
  }
  return Response.json(balance);
}

function repriced(odds: string): DemoMatch['markets'] {
  return liveMatch().markets.map((market) => ({
    ...market,
    selections: market.selections.map((item) =>
      item.selectionId === 'home' ? { ...item, odds } : item,
    ),
  }));
}

function renderSlip(): QueryClient {
  useSlipStore.getState().toggle({
    eventId: 'LM-05',
    market: 'match_winner',
    selectionId: 'home',
    label: 'home',
    odds: '1.80',
    isLive: true,
    startsAt: liveMatch().startsAt,
  });
  const client = new QueryClient();
  client.setQueryData(bettingKeys.match('LM-05'), offered);
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <QueryClientProvider client={client}>
        <SlipPanel />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
  return client;
}

beforeEach(() => {
  useSlipStore.getState().clear();
  offered = liveMatch();
  matchReads = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => Promise.resolve(answer(url))),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const placeButton = (): HTMLElement => screen.getByRole('button', { name: en.slip.place });

describe('slip: a pick that is no longer offered', () => {
  it.each([
    ['the match stopped offering its market', liveMatch({ markets: [] }), 'notOffered'],
    [
      'its market is suspended',
      liveMatch({ markets: liveMatch().markets.map((m) => ({ ...m, isSuspended: true })) }),
      'suspended',
    ],
    [
      'its id now plays another fixture at the same price (T124)',
      liveMatch({ startsAt: '2026-12-19T07:55:00.000Z', homeTeam: 'Tigers', awayTeam: 'Lions' }),
      'otherFixture',
    ],
  ] as const)(
    'says so when %s, disables Place bet and lets the player remove it',
    async (_name, next, key) => {
      const client = renderSlip();
      await waitFor(() => {
        expect(placeButton()).toBeEnabled();
      });
      offered = next;
      act(() => {
        client.setQueryData(bettingKeys.match('LM-05'), next);
      });
      expect(await screen.findByText(en.slip[key])).toBeInTheDocument();
      expect(placeButton()).toBeDisabled();

      await userEvent.click(screen.getByRole('button', { name: en.slip.remove }));
      expect(screen.getByText(en.slip.empty)).toBeInTheDocument();
      expect(screen.queryByText(en.slip[key])).not.toBeInTheDocument();
    },
  );

  it('reads the match again after a rejected price, so the new one is there to accept', async () => {
    renderSlip();
    await waitFor(() => {
      expect(placeButton()).toBeEnabled();
    });
    const before = matchReads;
    await userEvent.click(placeButton());
    expect(await screen.findByRole('button', { name: en.slip.acceptOdds })).toBeInTheDocument();
    expect(matchReads).toBeGreaterThan(before);
  });

  it('has the labels in every language', () => {
    for (const locale of LOCALES) {
      const { slip } = getMessages(locale);
      expect(slip.notOffered).toBeTruthy();
      expect(slip.suspended).toBeTruthy();
      expect(slip.otherFixture).toBeTruthy();
    }
  });
});
