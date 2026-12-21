import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from 'i18n';
import { SportsbookFrame } from '../components/sportsbook-frame';
import { BalancePill } from '../features/account/balance-pill';
import { useOpenBetsStore } from '../features/betting/open-bets-store';
import { useSlipStore } from '../features/betting/slip-store';
import { bettingApi } from '../features/betting/betting-api';
import type { DemoMatch } from 'contracts';
import { EventPage } from '../features/sportsbook/event-page';
import { MatchListPage } from '../features/sportsbook/match-list-page';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

const messages = getMessages('en');
/** A market key the i18n catalogue does not know yet is shown readable (T47 markets arrive without UI changes). */
const CORRECT_SCORE = 'Correct score';
/** Line markets carry their line in the title and in the over/under labels (T47). */
const TOTAL_GOALS = messages.market.total_goals.replace('{line}', '2.5');

const inHours = (hours: number): string => new Date(Date.now() + hours * 36e5).toISOString();
const match = {
  matchId: 'E-1',
  competition: 'Serie A',
  homeTeam: 'Lions',
  awayTeam: 'Tigers',
  startsAt: inHours(30),
  isLive: false,
  phase: 'PRE' as const,
  asOf: new Date().toISOString(),
  markets: [
    {
      market: 'match_winner',
      isLive: false,
      isSuspended: false,
      selections: [
        { selectionId: 'home', label: 'home', odds: '2.30' },
        { selectionId: 'draw', label: 'draw', odds: '3.10' },
        { selectionId: 'away', label: 'away', odds: '3.00' },
      ],
    },
    {
      market: 'total_goals_2_5',
      group: 'total_goals',
      line: '2.5',
      isLive: false,
      isSuspended: false,
      selections: [
        { selectionId: 'over', label: 'over', odds: '4.00' },
        { selectionId: 'under', label: 'under', odds: '1.20' },
      ],
    },
    {
      market: 'correct_score',
      isLive: false,
      isSuspended: false,
      selections: ['1-0', '2-0', '2-1', '0-0', '1-1', '0-1'].map((score) => ({
        selectionId: score,
        label: score,
        odds: '9.00',
      })),
    },
  ],
};
let wallet = '100.00';
let reserveDecision: { decision: 'ACCEPTED' | 'REJECTED'; reasonCodes: string[] } = {
  decision: 'ACCEPTED',
  reasonCodes: [],
};
let calls: { url: string; body?: Record<string, unknown> }[] = [];
let desktop = true;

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
  if (url === '/api/player/me') {
    return Promise.resolve(Response.json({ username: 'player1', balance: balance(wallet) }));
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
  if (url === '/api/demo/matches') return Promise.resolve(Response.json([match]));
  if (url.startsWith('/api/demo/match')) {
    if (url.includes('matchId=GONE')) {
      return Promise.resolve(
        Response.json({ code: 'NOT_FOUND', message: 'x', requestId: 'r' }, { status: 404 }),
      );
    }
    return Promise.resolve(Response.json(match));
  }
  return bffFetch(url) ?? Promise.resolve(new Response('{}', { status: 404 }));
}

function renderPage(page: ReactElement): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <QueryClientProvider client={client}>
        <BalancePill />
        <SportsbookFrame>{page}</SportsbookFrame>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  wallet = '100.00';
  reserveDecision = { decision: 'ACCEPTED', reasonCodes: [] };
  calls = [];
  desktop = true;
  useSlipStore.getState().clear();
  useOpenBetsStore.getState().clear();
  vi.stubGlobal('fetch', vi.fn(fakeFetch));
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: desktop,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const group = (): HTMLElement => screen.getByRole('group', { name: /Lions vs Tigers/ });
const row = (): HTMLElement => screen.getByRole('article', { name: /Lions vs Tigers/ });
const liveRow = (): HTMLElement => screen.getByRole('article', { name: /Pumas vs Jaguars/ });

const goals25 = {
  market: 'total_goals_2_5',
  group: 'total_goals',
  line: '2.5',
  isLive: true,
  isSuspended: false,
  selections: [
    { selectionId: 'over', label: 'over', odds: '1.63' },
    { selectionId: 'under', label: 'under', odds: '2.23' },
  ],
};
const liveMatch = {
  matchId: 'L-1',
  competition: 'Copa Libertadores',
  homeTeam: 'Pumas',
  awayTeam: 'Jaguars',
  startsAt: new Date(Date.now() - 36e5).toISOString(),
  isLive: true,
  phase: '1H' as const,
  // Ahead of the test clock, so it does not tick while the test asserts
  asOf: inHours(1),
  live: {
    minute: 23,
    elapsedSeconds: 1380,
    running: true,
    homeScore: 1,
    awayScore: 0,
    events: [],
  },
  markets: [
    {
      market: 'match_winner',
      isLive: true,
      isSuspended: false,
      selections: [
        { selectionId: 'home', label: 'home', odds: '2.81' },
        { selectionId: 'draw', label: 'draw', odds: '3.64' },
        { selectionId: 'away', label: 'away', odds: '2.37' },
      ],
    },
    goals25,
  ],
};
const italian = { ...match, countryCode: 'IT' };

function withCatalogue(list: unknown[]): void {
  vi.spyOn(bettingApi, 'getMatches').mockResolvedValue(list as DemoMatch[]);
}

async function openUpcoming(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  const tabs = screen.getAllByRole('tab');
  const tab = tabs.find((item) => /^(Today|Tomorrow|Upcoming)\s*[1-9]/.test(item.textContent));
  if (tab === undefined) throw new Error('no upcoming tab with matches');
  await user.click(tab);
}

async function openLive(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(screen.getByRole('tab', { name: /^Live\s*\d/ }));
}

describe('match list: the GANNAR list page (T48b)', () => {
  it('shows the circular spinner while the matches load', () => {
    renderPage(<MatchListPage scope="all" />);
    expect(screen.getAllByRole('status', { name: messages.common.loading })[0]).toBeInTheDocument();
  });

  it('has the breadcrumb chips with the current page in blue', async () => {
    renderPage(<MatchListPage scope="all" />);
    await screen.findByRole('article', { name: /Lions vs Tigers/ });
    const trail = screen.getByRole('navigation', { name: messages.sportsbook.breadcrumb });
    expect(within(trail).getByRole('link', { name: messages.sportsbook.home })).toHaveAttribute(
      'href',
      '/',
    );
    expect(within(trail).getByText(messages.sportsbook.football)).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('featured carousel: a card with kickoff, league, two team lines, market label and three odds', async () => {
    withCatalogue([italian]);
    renderPage(<MatchListPage scope="all" />);
    const carousel = await screen.findByRole('region', { name: messages.sportsbook.featured });
    const card = within(carousel).getByRole('group', { name: /Lions vs Tigers/ });
    expect(within(card).getByText(/^\d\d\/\d\d · \d\d:\d\d$/)).toBeInTheDocument();
    expect(within(card).getByText('Italy - Serie A')).toBeInTheDocument();
    expect(within(card).getAllByText('Lions')).toHaveLength(2); // team line + odds label
    expect(within(card).getAllByText('Tigers')).toHaveLength(2);
    expect(
      within(card).getByText(messages.sportsbook.shortMarket.match_winner),
    ).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: /Lions.*2\.30/ })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: /Draw.*3\.10/ })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: /Tigers.*3\.00/ })).toBeInTheDocument();
  });
});

describe('skip link to the bet slip (T118)', () => {
  const skipLinks = (): HTMLElement[] =>
    screen.queryAllByRole('link', { name: messages.slip.skipTo });

  it('comes before the matches and targets the desktop panel, which takes focus', async () => {
    renderPage(<MatchListPage scope="all" />);
    const first = await screen.findByRole('article', { name: /Lions vs Tigers/ });
    const [link] = skipLinks();
    expect(skipLinks()).toHaveLength(1);
    expect(link).toHaveAttribute('href', '#bet-slip');
    expect(link?.compareDocumentPosition(first)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    const panel = screen.getByRole('complementary', { name: messages.slip.panel });
    expect(panel).toHaveAttribute('id', 'bet-slip');
    expect(panel).toHaveAttribute('tabindex', '-1');
  });

  it('on a phone targets the button that opens the slip', async () => {
    desktop = false;
    renderPage(<MatchListPage scope="all" />);
    await screen.findByRole('article', { name: /Lions vs Tigers/ });
    expect(screen.getByRole('button', { name: /Bet slip/ })).toHaveAttribute('id', 'bet-slip');
  });

  it('is offered again right after the picked odd, so the other cards are not tabbed through', async () => {
    const user = userEvent.setup();
    renderPage(<EventPage matchId="E-1" />);
    const odd = await screen.findByRole('button', { name: /Lions.*2\.30/ });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /player1|\$100\.00/ })).toBeInTheDocument();
    });
    await user.click(odd);
    expect(skipLinks()).toHaveLength(2);
    expect(odd.nextElementSibling).toBe(skipLinks()[1]);
  });
});

describe('match list: featured carousel (T48b)', () => {
  it('featured carousel: the arrow buttons scroll the row', async () => {
    const scrollBy = vi.fn<(options: ScrollToOptions) => void>();
    Element.prototype.scrollBy = scrollBy as unknown as Element['scrollBy'];
    const user = userEvent.setup();
    renderPage(<MatchListPage scope="all" />);
    const carousel = await screen.findByRole('region', { name: messages.sportsbook.featured });
    await user.click(
      within(carousel).getByRole('button', { name: messages.sportsbook.nextMatches }),
    );
    await user.click(
      within(carousel).getByRole('button', { name: messages.sportsbook.previousMatches }),
    );
    expect(scrollBy).toHaveBeenCalledTimes(2);
    const [next, previous] = scrollBy.mock.calls.map(([options]) => options.left ?? 0);
    expect(next).toBeGreaterThan(0);
    expect(previous).toBeLessThan(0);
  });

  it('featured card: the arrows cycle its market and skip markets that do not fit three buttons', async () => {
    const user = userEvent.setup();
    renderPage(<MatchListPage scope="all" />);
    await screen.findByRole('region', { name: messages.sportsbook.featured });
    await user.click(within(group()).getByRole('button', { name: messages.sportsbook.nextMarket }));
    expect(within(group()).getByText(TOTAL_GOALS)).toBeInTheDocument();
    expect(within(group()).getAllByRole('button', { name: /\d\.\d\d$/ })).toHaveLength(2);
    await user.click(within(group()).getByRole('button', { name: messages.sportsbook.nextMarket }));
    expect(
      within(group()).getByText(messages.sportsbook.shortMarket.match_winner),
    ).toBeInTheDocument();
    await user.click(
      within(group()).getByRole('button', { name: messages.sportsbook.previousMarket }),
    );
    expect(within(group()).getByText(TOTAL_GOALS)).toBeInTheDocument();
  });
});

describe('match list: tabs, columns and groups (T48b)', () => {
  it('time tabs with counts and the by league / by time toggle', async () => {
    const user = userEvent.setup();
    renderPage(<MatchListPage scope="all" />);
    await screen.findByRole('article', { name: /Lions vs Tigers/ });
    const sections = screen.getByRole('tablist', { name: messages.sportsbook.sections });
    expect(within(sections).getAllByRole('tab')).toHaveLength(4);
    expect(within(sections).getByRole('tab', { name: /Live\s*0/ })).toBeInTheDocument();
    const counted = within(sections)
      .getAllByRole('tab')
      .filter((tab) => /[1-9]/.test(tab.textContent));
    expect(counted).toHaveLength(1);
    expect(counted[0]).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: messages.sportsbook.byLeague })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('heading', { name: 'Serie A' })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: messages.sportsbook.byTime }));
    expect(screen.queryByRole('heading', { name: 'Serie A' })).not.toBeInTheDocument();
    expect(row()).toBeInTheDocument();
  });

  it('market columns bar: two Radix selects, 1x2 and total goals by default, and the rows follow them', async () => {
    withCatalogue([italian, liveMatch]);
    const user = userEvent.setup();
    renderPage(<MatchListPage scope="all" />);
    const first = await screen.findByRole('combobox', { name: messages.sportsbook.marketColumn1 });
    const second = screen.getByRole('combobox', { name: messages.sportsbook.marketColumn2 });
    // a Radix trigger, not a native select, so the open list can be styled like the GANNAR one
    expect(first.tagName).toBe('BUTTON');
    expect(first).toHaveTextContent(messages.sportsbook.shortMarket.match_winner);
    expect(second).toHaveTextContent(TOTAL_GOALS);
    await openLive(user);
    expect(within(liveRow()).getByRole('button', { name: /Over 2\.5.*1\.63/ })).toBeInTheDocument();
    expect(
      within(liveRow()).getByRole('button', { name: /Under 2\.5.*2\.23/ }),
    ).toBeInTheDocument();
    await user.click(second);
    const list = await screen.findByRole('listbox');
    expect(within(list).getAllByRole('option').length).toBeGreaterThan(1);
    const choice = within(list).getAllByRole('option')[1] as HTMLElement;
    const chosen = choice.textContent;
    await user.click(choice);
    expect(list).not.toBeInTheDocument();
    // the trigger shows the market picked for the second column
    expect(second).toHaveTextContent(chosen);
  });
});

describe('match list: market select, chevrons and card width (T48c)', () => {
  it('market select works with the keyboard only', async () => {
    withCatalogue([italian, liveMatch]);
    const user = userEvent.setup();
    renderPage(<MatchListPage scope="all" />);
    const first = await screen.findByRole('combobox', { name: messages.sportsbook.marketColumn1 });
    first.focus();
    await user.keyboard('{Enter}');
    const list = await screen.findByRole('listbox');
    expect(within(list).getAllByRole('option').length).toBeGreaterThan(1);
    await user.keyboard('{ArrowDown}{Enter}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    // the closed combobox gives way to the Radix one on the first press (T182)
    const after = screen.getByRole('combobox', { name: messages.sportsbook.marketColumn1 });
    expect(after).not.toHaveTextContent(messages.sportsbook.shortMarket.match_winner);
    await waitFor(() => {
      expect(after).toHaveFocus();
    });
  });

  it('the double chevron sits next to the market label on a card and on a row', async () => {
    withCatalogue([italian, liveMatch]);
    const user = userEvent.setup();
    renderPage(<MatchListPage scope="all" />);
    await screen.findByRole('article', { name: /Lions vs Tigers/ });
    const label = within(group()).getByText(messages.sportsbook.shortMarket.match_winner);
    expect(label.parentElement?.querySelector('svg.lucide-chevrons-right')).not.toBeNull();
    await openLive(user);
    expect(liveRow().querySelectorAll('svg.lucide-chevrons-right')).toHaveLength(2);
  });

  it('card width: about 255 px like the reference, the row scrolls', async () => {
    withCatalogue([italian]);
    renderPage(<MatchListPage scope="all" />);
    const card = (await screen.findByRole('group', { name: /Lions vs Tigers/ })).closest('li');
    expect(card?.className).toContain('w-[255px]');
  });

  it('league group header: star, flag, name and a collapse button; the star floats the league up', async () => {
    withCatalogue([
      italian,
      liveMatch,
      { ...liveMatch, matchId: 'L-2', competition: 'Other', homeTeam: 'A', awayTeam: 'B' },
    ]);
    const user = userEvent.setup();
    renderPage(<MatchListPage scope="live" />);
    await screen.findByRole('article', { name: /Pumas vs Jaguars/ });
    const headings = (): string[] =>
      screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings()).toEqual(['Copa Libertadores', 'Other']);
    const star = screen.getByRole('button', { name: 'Favorite Other' });
    expect(star).toHaveAttribute('aria-pressed', 'false');
    await user.click(star);
    expect(star).toHaveAttribute('aria-pressed', 'true');
    expect(headings()).toEqual(['Other', 'Copa Libertadores']);
    const toggle = screen.getAllByRole('button', { name: /Show or hide Other/ })[0] as HTMLElement;
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await user.click(toggle);
    expect(screen.getByRole('article', { name: /A vs B/, hidden: true })).not.toBeVisible();
  });
});

describe('match list: rows (T48b)', () => {
  it('a live row: red badge with the minute, the two teams with the live score, 3 + 2 odds, chevron to the match', async () => {
    withCatalogue([italian, liveMatch]);
    const user = userEvent.setup();
    renderPage(<MatchListPage scope="all" />);
    await screen.findByRole('article', { name: /Lions vs Tigers/ });
    await openLive(user);
    const live = liveRow();
    expect(within(live).getByText(messages.sportsbook.liveBadge)).toBeInTheDocument();
    expect(within(live).getByText('1H | 23:00')).toBeInTheDocument();
    expect(within(live).getByText('Copa Libertadores')).toBeInTheDocument();
    expect(within(live).getByLabelText('Pumas 1, Jaguars 0')).toBeInTheDocument();
    const first = within(live).getByRole('group', { name: messages.market.match_winner });
    expect(within(first).getAllByRole('button')).toHaveLength(3);
    expect(within(first).getByRole('button', { name: /Pumas.*2\.81/ })).toBeInTheDocument();
    expect(within(first).getByRole('button', { name: /Draw.*3\.64/ })).toBeInTheDocument();
    expect(within(live).getAllByRole('group')).toHaveLength(2);
    expect(within(live).getByRole('link', { name: /Pumas vs Jaguars/ })).toHaveAttribute(
      'href',
      '/match/L-1',
    );
  });

  it('an upcoming row shows date and time instead of the badge, no score, and the league with its flag', async () => {
    withCatalogue([italian, liveMatch]);
    const user = userEvent.setup();
    renderPage(<MatchListPage scope="all" />);
    // Live has a single card, so the list opens on the upcoming section (D936)
    await screen.findByRole('article', { name: /Lions vs Tigers/ });
    expect(screen.queryByRole('article', { name: /Pumas vs Jaguars/ })).not.toBeInTheDocument();
    await openLive(user);
    expect(liveRow()).toBeInTheDocument();
    await openUpcoming(user);
    const upcoming = row();
    expect(within(upcoming).getByText(/^\d\d\/\d\d · \d\d:\d\d$/)).toBeInTheDocument();
    expect(within(upcoming).queryByText(messages.sportsbook.liveBadge)).not.toBeInTheDocument();
    expect(within(upcoming).queryByLabelText(/Lions \d/)).not.toBeInTheDocument();
    expect(within(upcoming).getByText('Italy - Serie A')).toBeInTheDocument();
    expect(within(upcoming).getByRole('link', { name: /Lions vs Tigers/ })).toHaveAttribute(
      'href',
      '/match/E-1',
    );
  });

  it('a live match from an older contract (no clock) still shows the badge and no score', async () => {
    withCatalogue([{ ...liveMatch, live: undefined }]);
    renderPage(<MatchListPage scope="all" />);
    const live = await screen.findByRole('article', { name: /Pumas vs Jaguars/ });
    expect(within(live).getByText(messages.sportsbook.liveBadge)).toBeInTheDocument();
    expect(within(live).queryByLabelText(/Pumas \d/)).not.toBeInTheDocument();
  });
});

describe('a finished match (T106)', () => {
  it('says full time without the live badge, even while the feed still marks it as live', async () => {
    withCatalogue([{ ...liveMatch, phase: 'FT', isLive: true }]);
    renderPage(<MatchListPage scope="all" />);
    const finished = await screen.findByRole('article', { name: /Pumas vs Jaguars/ });
    expect(within(finished).getByText(messages.sportsbook.fullTime)).toBeInTheDocument();
    expect(within(finished).queryByText(messages.sportsbook.liveBadge)).not.toBeInTheDocument();
  });
});

describe('event page (T48)', () => {
  it('shows the teams header, the breadcrumb and one collapsible card per market', async () => {
    renderPage(<EventPage matchId="E-1" />);
    expect(await screen.findByRole('heading', { name: /Lions vs Tigers/ })).toBeInTheDocument();
    const trail = screen.getByRole('navigation', { name: messages.sportsbook.breadcrumb });
    expect(within(trail).getByText('Serie A')).toBeInTheDocument();
    expect(within(trail).getByText('Lions vs Tigers')).toHaveAttribute('aria-current', 'page');
    for (const title of [messages.market.match_winner, TOTAL_GOALS, CORRECT_SCORE]) {
      expect(screen.getByRole('heading', { name: title, level: 2 })).toBeInTheDocument();
    }
    // asked the API for this very match
    expect(calls.some((c) => c.url === '/api/demo/match?matchId=E-1')).toBe(true);
  });

  it('lays selections in columns by count and collapses a market with the minus button', async () => {
    const user = userEvent.setup();
    renderPage(<EventPage matchId="E-1" />);
    await screen.findByRole('heading', { name: /Lions vs Tigers/ });
    const winner = screen.getByRole('region', { name: messages.market.match_winner });
    expect(within(winner).getByRole('list')).toHaveAttribute('data-columns', '3');
    expect(
      within(screen.getByRole('region', { name: TOTAL_GOALS })).getByRole('list'),
    ).toHaveAttribute('data-columns', '2');
    const toggle = within(winner).getByRole('button', { name: messages.sportsbook.collapse });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await user.click(toggle);
    expect(within(winner).queryByRole('button', { name: /2\.30/ })).not.toBeInTheDocument();
    expect(
      within(winner).getByRole('button', { name: messages.sportsbook.expand }),
    ).toHaveAttribute('aria-expanded', 'false');
  });

  it('marks the selected odds and puts the pick in the slip; picking it again removes it', async () => {
    const user = userEvent.setup();
    renderPage(<EventPage matchId="E-1" />);
    const winner = await screen.findByRole('region', { name: messages.market.match_winner });
    const home = within(winner).getByRole('button', { name: /Lions.*2\.30/ });
    expect(home).toHaveAttribute('aria-pressed', 'false');
    await user.click(home);
    expect(home).toHaveAttribute('aria-pressed', 'true');
    const slip = screen.getByRole('complementary', { name: messages.slip.panel });
    expect(
      within(within(slip).getByRole('list', { name: messages.slip.title })).getByText('2.30'),
    ).toBeInTheDocument();
    await user.click(home);
    expect(home).toHaveAttribute('aria-pressed', 'false');
    expect(within(slip).getByText(messages.slip.empty)).toBeInTheDocument();
  });

  it('says so when the match does not exist', async () => {
    renderPage(<EventPage matchId="GONE" />);
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.sportsbook.matchNotFound);
    expect(screen.getByRole('link', { name: messages.sportsbook.backToList })).toHaveAttribute(
      'href',
      '/',
    );
  });
});

async function pickOnCard(label: RegExp): Promise<void> {
  const user = userEvent.setup();
  await screen.findByRole('article', { name: /Lions vs Tigers/ });
  await user.click(within(row()).getByRole('button', { name: label }));
}

const SENT_PICK = {
  market: 'match_winner',
  selectionId: 'home',
  odds: '2.30',
  startsAt: match.startsAt,
};

describe('bet slip panel: the reserve -> debit flow and settle are unchanged (T48)', () => {
  it('computes the potential payout and holds one selection of a match (D949)', async () => {
    const user = userEvent.setup();
    renderPage(<EventPage matchId="E-1" />);
    await screen.findByRole('heading', { name: /Lions vs Tigers/ });
    const click = async (market: string, name: RegExp): Promise<void> => {
      await user.click(
        within(screen.getByRole('region', { name: market })).getByRole('button', { name }),
      );
    };
    await click(messages.market.match_winner, /Lions/);
    await click(TOTAL_GOALS, /Over 2\.5.*4\.00/);
    // Another market of the same match replaces the pick: 10.00 x 4.00, never 2.30 x 4.00
    expect(screen.getByText('$40.00')).toBeInTheDocument();
    await click(CORRECT_SCORE, /1-0/);
    expect(
      within(screen.getByRole('list', { name: messages.slip.title })).getAllByRole('listitem'),
    ).toHaveLength(1);
  });

  it('CA-2: places an accepted bet through the BFF and the balance drops by the stake', async () => {
    const user = userEvent.setup();
    renderPage(<MatchListPage scope="all" />);
    await pickOnCard(/Lions.*2\.30/);
    await user.click(screen.getByRole('button', { name: messages.slip.place }));
    expect(await screen.findByText('$90.00')).toBeInTheDocument();
    expect(await screen.findByText(messages.player.betAccepted)).toBeInTheDocument();
    const bets = calls.filter((c) => c.url.startsWith('/api/wallet'));
    // The browser names the match, stake and picks; never a player id, odds or a payout (D913).
    expect(bets).toEqual([
      {
        url: '/api/wallet/bet',
        body: {
          key: expect.any(String) as string,
          matchId: 'E-1',
          stake: '10.00',
          picks: [SENT_PICK],
        },
      },
    ]);
    await user.click(screen.getByRole('tab', { name: messages.slip.tabMyBets }));
    expect(screen.getByRole('region', { name: messages.player.openBets })).toHaveTextContent(
      'Home',
    );
  });

  it('CA-3: a rejected bet shows the localized reason, never debits, and the balance is unchanged', async () => {
    reserveDecision = { decision: 'REJECTED', reasonCodes: ['STAKE_ABOVE_MAX'] };
    const user = userEvent.setup();
    renderPage(<MatchListPage scope="all" />);
    await pickOnCard(/Lions.*2\.30/);
    await user.click(screen.getByRole('button', { name: messages.slip.place }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(messages.player.betRejected);
    expect(alert).toHaveTextContent(messages.reason.STAKE_ABOVE_MAX);
    expect(alert).toHaveTextContent(messages.player.balanceUnchanged);
    expect(screen.getByText('$100.00')).toBeInTheDocument();
  });
});

describe('bet slip panel: refusals and settle (T48)', () => {
  it('refuses an invalid stake before calling the API', async () => {
    const user = userEvent.setup();
    renderPage(<MatchListPage scope="all" />);
    await pickOnCard(/Lions.*2\.30/);
    const stake = screen.getByLabelText(messages.slip.stakeLabel);
    await user.clear(stake);
    await user.type(stake, '0.00');
    expect(screen.getByRole('button', { name: messages.slip.place })).toBeDisabled();
    expect(calls.some((c) => c.url === '/api/wallet/bet')).toBe(false);
  });

  it('finishes the match from My bets, settles the open bets and refreshes the balance', async () => {
    const user = userEvent.setup();
    renderPage(<MatchListPage scope="all" />);
    await pickOnCard(/Lions.*2\.30/);
    await user.click(screen.getByRole('button', { name: messages.slip.place }));
    await screen.findByText('$90.00');
    await user.click(screen.getByRole('tab', { name: messages.slip.tabMyBets }));
    await user.click(screen.getByRole('button', { name: messages.player.finishMatch }));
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

describe('bet slip on mobile: a bottom sheet (T48)', () => {
  it('shows a bar with the count that opens the slip in a dialog', async () => {
    desktop = false;
    const user = userEvent.setup();
    renderPage(<MatchListPage scope="all" />);
    await pickOnCard(/Lions.*2\.30/);
    expect(
      screen.queryByRole('complementary', { name: messages.slip.panel }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Bet slip \(1\)/ }));
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByLabelText(messages.slip.stakeLabel)).toBeInTheDocument();
    expect(within(sheet).getByRole('tab', { name: messages.slip.tabSlip })).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: messages.slip.closeSheet }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });
});
