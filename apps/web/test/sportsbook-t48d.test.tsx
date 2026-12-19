import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages, type Locale } from 'i18n';
import type { DemoMatch } from 'contracts';
import { FeaturedCarousel } from '../features/sportsbook/featured-carousel';
import { liveClock } from '../features/sportsbook/model';
import { MatchRow } from '../features/sportsbook/match-row';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

const market = (id: string, labels: string[]): DemoMatch['markets'][number] => ({
  market: id,
  isLive: false,
  isSuspended: false,
  selections: labels.map((label, i) => ({
    selectionId: label,
    label,
    odds: `${String(i + 2)}.00`,
  })),
});
const base: DemoMatch = {
  matchId: 'M-1',
  competition: 'Premier League',
  countryCode: 'GB-ENG',
  homeTeam: 'Brentford',
  awayTeam: 'Newcastle',
  startsAt: new Date(Date.now() + 36e5).toISOString(),
  isLive: false,
  phase: 'PRE',
  asOf: new Date().toISOString(),
  markets: [market('match_winner', ['home', 'draw', 'away'])],
};
const live: DemoMatch = {
  ...base,
  isLive: true,
  phase: '1H',
  live: {
    minute: 38,
    elapsedSeconds: 2280,
    running: true,
    homeScore: 1,
    awayScore: 0,
    events: [],
  },
};

function renderIn(locale: Locale, ui: React.ReactElement): void {
  render(
    <NextIntlClientProvider locale={locale} messages={getMessages(locale)}>
      <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  // a visitor without a session (T55): the odds buttons ask who is signed in
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response('{}', { status: 401 }))),
  );
});

describe('live clock (T48d)', () => {
  it.each([
    [1, 1, '01:00'],
    [38, 1, '38:00'],
    [45, 1, '45:00'],
    [46, 2, '46:00'],
    [90, 2, '90:00'],
  ])('minute %i is period %i, clock %s', (minute, period, clock) => {
    expect(liveClock(minute)).toEqual({ period, clock });
  });

  it.each([
    ['en', '1H | 38:00'],
    ['es', '1M | 38:00'],
    ['pt', '1T | 38:00'],
  ] as const)('a live row shows period and clock in %s', (locale, text) => {
    // a running clock advances 3.3 match seconds per real second, so a slow render would read 38:01:
    // this test is about the label, so the clock is stopped
    const now = { ...live, live: { ...live.live, running: false } } as DemoMatch;
    renderIn(locale, <MatchRow match={now} columns={['match_winner', 'total_goals']} />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });
});

describe('league line (T48d)', () => {
  it.each([
    ['en', 'England - Premier League'],
    ['es', 'Inglaterra - Premier League'],
    ['pt', 'Inglaterra - Premier League'],
  ] as const)('the card and the row write "Country - League" in %s', (locale, text) => {
    renderIn(
      locale,
      <>
        <FeaturedCarousel matches={[base]} />
        <MatchRow match={base} columns={['match_winner', 'total_goals']} />
      </>,
    );
    expect(screen.getAllByText(text)).toHaveLength(2);
  });

  it('a competition that already names its country is not prefixed twice', () => {
    renderIn(
      'en',
      <MatchRow
        match={{ ...base, competition: 'England - Premier League' }}
        columns={['match_winner', 'total_goals']}
      />,
    );
    expect(screen.getByText('England - Premier League')).toBeInTheDocument();
  });

  it('without a country code the league stands alone', () => {
    const bare: DemoMatch = { ...base };
    delete bare.countryCode;
    renderIn('en', <MatchRow match={bare} columns={['match_winner', 'total_goals']} />);
    expect(screen.getByText('Premier League')).toBeInTheDocument();
  });
});

describe('row end button (T48d)', () => {
  it('is a chevron-down link to the match with an accessible name', () => {
    renderIn('en', <MatchRow match={base} columns={['match_winner', 'total_goals']} />);
    const link = screen.getByRole('link', { name: 'Expand markets: Brentford vs Newcastle' });
    expect(link).toHaveAttribute('href', '/match/M-1');
    expect(link.querySelector('svg.lucide-chevron-down')).not.toBeNull();
  });
});

describe('stat icons (T48d)', () => {
  it('live rows have three decorative icons before the league', () => {
    renderIn('en', <MatchRow match={live} columns={['match_winner', 'total_goals']} />);
    const icons = screen.getByTestId('stat-icons');
    expect(icons).toHaveAttribute('aria-hidden', 'true');
    expect(icons.querySelectorAll('svg')).toHaveLength(3);
  });

  it('upcoming rows have none', () => {
    renderIn('en', <MatchRow match={base} columns={['match_winner', 'total_goals']} />);
    expect(screen.queryByTestId('stat-icons')).toBeNull();
  });
});

describe('carousel cards (T48d)', () => {
  it('each card is about 255 px wide, like the reference, and the row scrolls', () => {
    const matches = ['1', '2', '3', '4', '5', '6'].map((id) => ({ ...base, matchId: id }));
    renderIn('en', <FeaturedCarousel matches={matches} />);
    const items = within(screen.getByRole('region', { name: 'Featured matches' })).getAllByRole(
      'listitem',
    );
    expect(items).toHaveLength(6);
    expect(items[0]?.className).toContain('w-[255px]');
  });

  it('the odds buttons fill the card width', () => {
    renderIn('en', <FeaturedCarousel matches={[base]} />);
    const buttons = screen.getAllByRole('button', { pressed: false });
    expect(buttons[0]?.parentElement?.className).toContain('flex');
    expect(buttons[0]?.className).toContain('flex-1');
  });
});
