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
const TOTAL_GOALS = 'Total goals 2.5';

const inHours = (hours: number): string => new Date(Date.now() + hours * 36e5).toISOString();
const match = {
  matchId: 'E-1',
  competition: 'Serie A',
  homeTeam: 'Lions',
  awayTeam: 'Tigers',
  startsAt: inHours(30),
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
      market: 'total_goals_2_5',
      group: 'total_goals',
      line: '2.5',
      isLive: false,
      selections: [
        { selectionId: 'over', label: 'over', odds: '4.00' },
        { selectionId: 'under', label: 'under', odds: '1.20' },
      ],
    },
    {
      market: 'correct_score',
      isLive: false,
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
});

const card = (): HTMLElement => screen.getByRole('article', { name: /Lions vs Tigers/ });
const odds = (name: RegExp): HTMLElement => within(card()).getByRole('button', { name });

describe('match list (T48)', () => {
  it('shows the circular spinner while the matches load', () => {
    renderPage(<MatchListPage scope="all" />);
    expect(screen.getAllByRole('status', { name: messages.common.loading })[0]).toBeInTheDocument();
  });

  it('renders a card like the GANNAR one: kickoff, league, two team rows, market label, three odds', async () => {
    renderPage(<MatchListPage scope="all" />);
    const article = await screen.findByRole('article', { name: /Lions vs Tigers/ });
    expect(within(article).getByText(/^\d\d\/\d\d · \d\d:\d\d$/)).toBeInTheDocument();
    expect(within(article).getByText('Serie A')).toBeInTheDocument();
    expect(within(article).getAllByText('Lions')).toHaveLength(2); // team row + odds label
    expect(within(article).getAllByText('Tigers')).toHaveLength(2);
    expect(within(article).getByText(messages.market.match_winner)).toBeInTheDocument();
    // Odds of the three outcomes with the team names as labels
    expect(within(article).getByRole('button', { name: /Lions.*2\.30/ })).toBeInTheDocument();
    expect(within(article).getByRole('button', { name: /Draw.*3\.10/ })).toBeInTheDocument();
    expect(within(article).getByRole('button', { name: /Tigers.*3\.00/ })).toBeInTheDocument();
  });

  it('cycles the card markets with the arrows and skips markets that do not fit three buttons', async () => {
    const user = userEvent.setup();
    renderPage(<MatchListPage scope="all" />);
    await screen.findByRole('article', { name: /Lions vs Tigers/ });
    await user.click(within(card()).getByRole('button', { name: messages.sportsbook.nextMarket }));
    expect(within(card()).getByText(TOTAL_GOALS)).toBeInTheDocument();
    expect(within(card()).getAllByRole('button', { name: /\d\.\d\d$/ })).toHaveLength(2);
    // correct_score has 6 selections: not a card market, so the next arrow wraps to the first one
    await user.click(within(card()).getByRole('button', { name: messages.sportsbook.nextMarket }));
    expect(within(card()).getByText(messages.market.match_winner)).toBeInTheDocument();
    await user.click(
      within(card()).getByRole('button', { name: messages.sportsbook.previousMarket }),
    );
    expect(within(card()).getByText(TOTAL_GOALS)).toBeInTheDocument();
  });
});

describe('match list: sections, grouping and chrome (T48)', () => {
  it('shows Live / Today / Tomorrow / Upcoming with counts and the by league / by time toggle', async () => {
    const user = userEvent.setup();
    renderPage(<MatchListPage scope="all" />);
    await screen.findByRole('article', { name: /Lions vs Tigers/ });
    const sections = screen.getByRole('tablist', { name: messages.sportsbook.sections });
    expect(within(sections).getAllByRole('tab')).toHaveLength(4);
    expect(within(sections).getByRole('tab', { name: /Live\s*0/ })).toBeInTheDocument();
    // kickoff in 30 hours: tomorrow or the day after depending on the clock, never live
    const counted = within(sections)
      .getAllByRole('tab')
      .filter((tab) => /[1-9]/.test(tab.textContent));
    expect(counted).toHaveLength(1);
    const byLeague = screen.getByRole('tab', { name: messages.sportsbook.byLeague });
    expect(byLeague).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'Serie A' })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: messages.sportsbook.byTime }));
    expect(screen.queryByRole('heading', { name: 'Serie A' })).not.toBeInTheDocument();
    expect(screen.getByRole('article', { name: /Lions vs Tigers/ })).toBeInTheDocument();
  });

  it('opens the event page from the match link', async () => {
    renderPage(<MatchListPage scope="all" />);
    const link = await screen.findByRole('link', { name: /Lions.*Tigers/ });
    expect(link).toHaveAttribute('href', '/match/E-1');
  });

  it('has the sport tabs row with only real sports and the breadcrumb chips', async () => {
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
  await user.click(odds(label));
}

describe('bet slip panel: the reserve -> debit flow and settle are unchanged (T48)', () => {
  it('computes the potential payout and limits it to three selections', async () => {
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
    expect(screen.getByText('$92.00')).toBeInTheDocument(); // 10.00 x 2.30 x 4.00
    await click(messages.market.match_winner, /Draw/); // same market: replaces
    expect(
      within(screen.getByRole('list', { name: messages.slip.title })).getAllByRole('listitem'),
    ).toHaveLength(2);
    await click(CORRECT_SCORE, /1-0/);
    await click(CORRECT_SCORE, /2-0/); // same market again: replaces, still 3
    expect(
      screen.queryByText(messages.slip.maxSelections.replace(/\{.*/, '')),
    ).not.toBeInTheDocument();
  });

  it('CA-2: places an accepted bet through the BFF and the balance drops by the stake', async () => {
    const user = userEvent.setup();
    renderPage(<MatchListPage scope="all" />);
    await pickOnCard(/Lions/);
    await user.click(screen.getByRole('button', { name: messages.slip.place }));
    expect(await screen.findByText('$90.00')).toBeInTheDocument();
    expect(await screen.findByText(messages.player.betAccepted)).toBeInTheDocument();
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
    await user.click(screen.getByRole('tab', { name: messages.slip.tabMyBets }));
    expect(screen.getByRole('region', { name: messages.player.openBets })).toHaveTextContent(
      'Home',
    );
  });

  it('CA-3: a rejected bet shows the localized reason, never debits, and the balance is unchanged', async () => {
    reserveDecision = { decision: 'REJECTED', reasonCodes: ['STAKE_ABOVE_MAX'] };
    const user = userEvent.setup();
    renderPage(<MatchListPage scope="all" />);
    await pickOnCard(/Lions/);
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
    await pickOnCard(/Lions/);
    const stake = screen.getByLabelText(messages.slip.stakeLabel);
    await user.clear(stake);
    await user.type(stake, '0.00');
    expect(screen.getByRole('button', { name: messages.slip.place })).toBeDisabled();
    expect(calls.some((c) => c.url === '/api/wallet/bet')).toBe(false);
  });

  it('finishes the match from My bets, settles the open bets and refreshes the balance', async () => {
    const user = userEvent.setup();
    renderPage(<MatchListPage scope="all" />);
    await pickOnCard(/Lions/);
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
    await pickOnCard(/Lions/);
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
