import { render, screen } from '@testing-library/react';
import type { DemoBet } from 'contracts';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { getMessages } from 'i18n';
import { BetList } from '../features/account/bet-list';
import { settleOpenBets, type OpenBet } from '../features/betting/settle-match';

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

describe('history of an accumulator', () => {
  it('lists every leg with its match, selection and odds', () => {
    render(
      <NextIntlClientProvider locale="en" messages={getMessages('en')} timeZone="UTC">
        <BetList bets={[bet]} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText('Accumulator · 2 selections')).toBeInTheDocument();
    expect(screen.getByText(/LM-05 · .*Home.*1\.80/)).toBeInTheDocument();
    expect(screen.getByText(/LM-06 · .*Draw.*3\.60/)).toBeInTheDocument();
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
