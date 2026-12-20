import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { instanceOf, instanceStart, type DemoBet } from 'contracts';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from 'i18n';
import { BetList } from '../features/account/bet-list';
import { settleOpenBets, type OpenBet } from '../features/betting/settle-match';
import { liveMatch } from './fixtures/live-match';

// T136, CA-14: the legs of an accumulator are listed, and its matches settle together.
const bet: DemoBet = {
  reserveId: 'W-1',
  state: 'DEBITED',
  currency: 'USD',
  stake: '10.00',
  potentialPayout: '64.80',
  payout: null,
  settleResult: null,
  selections: [
    {
      eventId: 'LM-05',
      market: 'match_winner',
      selectionId: 'match_winner.home',
      odds: '1.80',
      isLive: false,
    },
    {
      eventId: 'LM-06',
      market: 'match_winner',
      selectionId: 'match_winner.draw',
      odds: '3.60',
      isLive: false,
    },
  ],
  createdAt: '2026-12-18T20:00:00.000Z',
};

const TEAMS: Record<string, [string, string]> = {
  'LM-05': ['Lions', 'Tigers'],
  'LM-06': ['Bears', 'Wolves'],
};

/** The BFF's match read, showing the fixture `cyclesAfterBet` cycles after the one the bet was made on. */
function stubMatches(cyclesAfterBet: number): void {
  vi.stubGlobal('fetch', (url: string) => {
    const matchId = new URL(url, 'http://web').searchParams.get('matchId') ?? '';
    const [first, second] = TEAMS[matchId] ?? ['', ''];
    const isSwapped = cyclesAfterBet % 2 === 1;
    const instance = instanceOf(matchId, new Date(bet.createdAt)) + cyclesAfterBet;
    return Promise.resolve(
      Response.json(
        liveMatch({
          matchId,
          homeTeam: isSwapped ? second : first,
          awayTeam: isSwapped ? first : second,
          startsAt: instanceStart(matchId, instance).toISOString(),
        }),
      ),
    );
  });
}

function renderList(): void {
  render(
    <NextIntlClientProvider locale="en" messages={getMessages('en')} timeZone="UTC">
      <QueryClientProvider client={new QueryClient()}>
        <BetList bets={[bet]} />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

describe('history of an accumulator', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lists every leg with its teams, selection and odds', async () => {
    stubMatches(0);
    renderList();
    expect(screen.getByText('Accumulator · 2 selections')).toBeInTheDocument();
    expect(await screen.findByText(/^Lions vs Tigers · .*Home.*1\.80/)).toBeInTheDocument();
    expect(await screen.findByText(/^Bears vs Wolves · .*Draw.*3\.60/)).toBeInTheDocument();
  });

  it('keeps who hosted when the bet was made, after the next cycle swapped home and away', async () => {
    stubMatches(1);
    renderList();
    expect(await screen.findByText(/^Lions vs Tigers · /)).toBeInTheDocument();
    expect(await screen.findByText(/^Bears vs Wolves · /)).toBeInTheDocument();
  });

  it('shows the match id while the teams cannot be read', () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(null, { status: 500 })));
    renderList();
    expect(screen.getByText(/^LM-05 · .*Home.*1\.80/)).toBeInTheDocument();
  });
});

describe('finishing the matches of an accumulator', () => {
  const open = (reserveId: string, eventIds: string[]): OpenBet => ({
    reserveId,
    matchId: eventIds[0] ?? '',
    stake: '10.00',
    potentialPayout: '40.00',
    ticket: `ticket-${reserveId}`,
    selections: eventIds.map((eventId) => ({
      eventId,
      market: 'match_winner',
      selectionId: 'home',
      label: 'home',
      odds: '2.00',
    })),
  });

  it('settles only the bets on exactly those matches, whatever the order of their legs', async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      bodies.push(JSON.parse(init?.body as string));
      const balance = {
        playerId: 'p',
        currency: 'USD',
        total: '1.00',
        held: '0.00',
        available: '1.00',
      };
      return Promise.resolve(
        Response.json({ results: { matchId: 'LM-05', outcomes: [] }, settled: [], balance }),
      );
    });
    await settleOpenBets('LM-05+LM-06', [
      open('R-1', ['LM-05']),
      open('R-2', ['LM-06', 'LM-05']),
      open('R-3', ['LM-05', 'LM-06']),
    ]);
    expect(bodies).toEqual([{ matchId: 'LM-05', tickets: ['ticket-R-2', 'ticket-R-3'] }]);
    vi.unstubAllGlobals();
  });
});
