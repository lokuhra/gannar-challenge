import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages, LOCALES, type Locale } from 'i18n';
import type { DemoMatch } from 'contracts';
import { MatchRow } from '../features/sportsbook/match-row';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

const balance = {
  playerId: 'player1',
  currency: 'USD',
  total: '100.00',
  held: '0.00',
  available: '100.00',
};
const winner: DemoMatch['markets'][number] = {
  market: 'match_winner',
  isLive: true,
  isSuspended: false,
  selections: [
    { selectionId: 'home', label: 'home', odds: '2.00' },
    { selectionId: 'away', label: 'away', odds: '3.00' },
  ],
};
const base: DemoMatch = {
  matchId: 'LM-01',
  homeTeam: 'Brentford',
  awayTeam: 'Newcastle',
  startsAt: new Date(Date.now() - 36e5).toISOString(),
  isLive: true,
  phase: '1H',
  asOf: new Date().toISOString(),
  live: {
    minute: 38,
    elapsedSeconds: 2280,
    running: true,
    homeScore: 1,
    awayScore: 0,
    events: [],
  },
  markets: [winner],
};
const COLUMNS = ['match_winner', 'total_goals'] as const;

function renderIn(locale: Locale, ui: ReactElement): void {
  render(
    <NextIntlClientProvider locale={locale} messages={getMessages(locale)}>
      <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

function stubSession(signedIn: boolean): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      if (url !== '/api/player/me') {
        const refusal = { code: 'UNAUTHORIZED', message: 'x', requestId: 'r' };
        return Promise.resolve(Response.json(refusal, { status: 401 }));
      }
      const me = signedIn ? { username: 'player1', balance } : { authenticated: false };
      return Promise.resolve(Response.json(me));
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the live score of a visitor is a preview (T55)', () => {
  beforeEach(() => {
    stubSession(false);
  });

  it.each(LOCALES)('a live row without a session says Preview in %s', async (locale) => {
    renderIn(locale, <MatchRow match={base} columns={COLUMNS} />);
    expect(
      await screen.findByText(getMessages(locale).sportsbook.scorePreview),
    ).toBeInTheDocument();
  });

  it('a signed-in player sees no preview tag, and a match that is not live never has one', async () => {
    stubSession(true);
    renderIn('en', <MatchRow match={base} columns={COLUMNS} />);
    await waitFor(() => {
      expect(screen.getByLabelText(/Brentford 1/)).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.queryByText('Preview')).not.toBeInTheDocument();
    });
    vi.unstubAllGlobals();
    stubSession(false);
    renderIn(
      'en',
      <MatchRow match={{ ...base, isLive: false, live: undefined }} columns={COLUMNS} />,
    );
    expect(screen.queryByText('Preview')).not.toBeInTheDocument();
  });
});

describe('a live match with no markets (T55)', () => {
  beforeEach(() => {
    stubSession(true);
  });

  it.each(LOCALES)('says the markets are temporarily unavailable in %s', (locale) => {
    renderIn(locale, <MatchRow match={{ ...base, markets: [] }} columns={COLUMNS} />);
    expect(screen.getByText(getMessages(locale).sportsbook.marketsUnavailable)).toBeInTheDocument();
  });

  it('keeps the dashes for an upcoming match that simply does not offer a market', () => {
    renderIn(
      'en',
      <MatchRow
        match={{ ...base, isLive: false, live: undefined, markets: [] }}
        columns={COLUMNS}
      />,
    );
    expect(screen.queryByText('Markets temporarily unavailable')).not.toBeInTheDocument();
  });
});
