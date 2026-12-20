import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from 'i18n';
import { SlipPanel } from '../features/betting/slip-panel';
import { useSlipStore, type SlipSelection } from '../features/betting/slip-store';
import { liveMatch } from './fixtures/live-match';

// T136, CA-13: up to 3 selections of different matches, never two of one match.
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
const startsAt = liveMatch().startsAt;
let bodies: { matchId: string; picks: Record<string, unknown>[] }[] = [];

function leg(eventId: string, selectionId = 'home', odds = '1.80'): SlipSelection {
  return {
    eventId,
    market: 'match_winner',
    selectionId,
    label: selectionId,
    odds,
    isLive: true,
    startsAt,
    eventName: `Match ${eventId}`,
  };
}

function answer(url: string, init?: RequestInit): Response {
  if (url.startsWith('/api/player/me')) return Response.json({ username: 'player1', balance });
  if (url === '/api/wallet/bet') {
    bodies.push(JSON.parse(init?.body as string) as (typeof bodies)[number]);
    return Response.json({ decision: 'REJECTED', reasonCodes: ['VELOCITY_LIMIT'], balance });
  }
  if (url.startsWith('/api/demo/match')) {
    const matchId = new URL(url, 'http://web').searchParams.get('matchId') ?? 'LM-05';
    return Response.json(liveMatch({ matchId }));
  }
  return Response.json(balance);
}

function renderSlip(): void {
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <QueryClientProvider client={new QueryClient()}>
        <SlipPanel />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  useSlipStore.getState().clear();
  bodies = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => Promise.resolve(answer(url, init))),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const legIds = (): string[] =>
  useSlipStore.getState().selections.map((item) => `${item.eventId}:${item.selectionId}`);

describe('slip store: an accumulator of different matches', () => {
  it('adds up to three matches and refuses a fourth', () => {
    const { toggle } = useSlipStore.getState();
    expect(toggle(leg('LM-01'))).toBe('added');
    expect(toggle(leg('LM-02'))).toBe('added');
    expect(toggle(leg('LM-03'))).toBe('added');
    expect(toggle(leg('LM-04'))).toBe('full');
    expect(legIds()).toEqual(['LM-01:home', 'LM-02:home', 'LM-03:home']);
  });

  it('never holds two picks of one match: the new one replaces it, also in a full slip', () => {
    const { toggle } = useSlipStore.getState();
    for (const id of ['LM-01', 'LM-02', 'LM-03']) toggle(leg(id));
    expect(toggle({ ...leg('LM-02'), market: 'total_goals', selectionId: 'over' })).toBe('added');
    expect(legIds()).toEqual(['LM-01:home', 'LM-02:over', 'LM-03:home']);
    expect(toggle({ ...leg('LM-02'), market: 'total_goals', selectionId: 'over' })).toBe('removed');
    expect(legIds()).toEqual(['LM-01:home', 'LM-03:home']);
  });
});

describe('bet slip: accumulator', () => {
  beforeEach(() => {
    useSlipStore.getState().toggle(leg('LM-05', 'home', '1.80'));
    useSlipStore.getState().toggle(leg('LM-06', 'draw', '3.60'));
  });

  it('shows the legs with their match, the combined odds and the payout, and places them all', async () => {
    renderSlip();
    expect(screen.getByText('Match LM-05')).toBeInTheDocument();
    expect(screen.getByText('Match LM-06')).toBeInTheDocument();
    expect(screen.getByText(en.slip.accumulator)).toBeInTheDocument();
    expect(screen.getByText('6.48')).toBeInTheDocument();
    expect(screen.getByText('$64.80')).toBeInTheDocument();
    const place = screen.getByRole('button', { name: en.slip.place });
    await waitFor(() => {
      expect(place).toBeEnabled();
    });
    await userEvent.click(place);
    await waitFor(() => {
      expect(bodies).toHaveLength(1);
    });
    expect(bodies[0]?.matchId).toBe('LM-05');
    expect(bodies[0]?.picks.map((pick) => pick['eventId'])).toEqual(['LM-05', 'LM-06']);
  });

  it('removes one leg by name and clears the slip', async () => {
    renderSlip();
    const remove = screen.getByRole('button', {
      name: `${en.slip.remove}: Match LM-05`,
    });
    await userEvent.click(remove);
    expect(legIds()).toEqual(['LM-06:draw']);
    await userEvent.click(screen.getByRole('button', { name: en.slip.clear }));
    expect(legIds()).toEqual([]);
    expect(screen.getByText(en.slip.empty)).toBeInTheDocument();
  });
});
