import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DemoMatch } from 'contracts';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from 'i18n';
import { SlipPanel } from '../features/betting/slip-panel';
import { useSlipStore } from '../features/betting/slip-store';
import { bettingKeys } from '../features/betting/use-betting';
import { liveMatch } from './fixtures/live-match';

// T69: one key per bet attempt, no poll for an empty slip, and a reason when two picks cannot be placed.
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
let urls: string[] = [];
let keys: string[] = [];
let betAnswer: () => Response;

const lost = (): Response =>
  Response.json({ code: 'INTERNAL', message: 'x', requestId: 'r' }, { status: 502 });
const rejected = (): Response =>
  Response.json({ decision: 'REJECTED', reasonCodes: ['VELOCITY_LIMIT'], balance });

function answer(url: string, init?: RequestInit): Response {
  urls.push(url);
  if (url.startsWith('/api/player/me')) return Response.json({ username: 'player1', balance });
  if (url === '/api/wallet/bet') {
    keys.push((JSON.parse(init?.body as string) as { key: string }).key);
    return betAnswer();
  }
  if (url.startsWith('/api/demo/match')) return Response.json(offered);
  return Response.json(balance);
}

function pick(market: string, selectionId: string, odds: string): void {
  useSlipStore.getState().toggle({
    eventId: 'LM-05',
    market,
    selectionId,
    label: selectionId,
    odds,
    isLive: true,
    startsAt: liveMatch().startsAt,
  });
}

function renderSlip(): void {
  const client = new QueryClient();
  if (useSlipStore.getState().selections.length > 0) {
    client.setQueryData(bettingKeys.match('LM-05'), offered);
  }
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <QueryClientProvider client={client}>
        <SlipPanel />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

const placeButton = (): HTMLElement => screen.getByRole('button', { name: en.slip.place });

/** Presses Place bet and waits for that request to be answered. */
async function press(): Promise<void> {
  const before = keys.length;
  await waitFor(() => {
    expect(placeButton()).toBeEnabled();
  });
  await userEvent.click(placeButton());
  await waitFor(() => {
    expect(keys).toHaveLength(before + 1);
    expect(screen.queryByRole('button', { name: en.slip.placing })).toBeNull();
  });
}

beforeEach(() => {
  useSlipStore.getState().clear();
  offered = liveMatch();
  urls = [];
  keys = [];
  betAnswer = lost;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => Promise.resolve(answer(url, init))),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('bet slip: one key per attempt', () => {
  beforeEach(() => {
    pick('match_winner', 'home', '1.80');
  });

  it('sends the same key again after a lost answer, also once a new price is accepted', async () => {
    renderSlip();
    await press();
    await press();
    useSlipStore.getState().acceptOdds('LM-05', 'match_winner', '1.80');
    await press();
    expect(new Set(keys).size).toBe(1);
  });

  it('takes a new key after a final answer', async () => {
    betAnswer = rejected;
    renderSlip();
    await press();
    await press();
    expect(new Set(keys).size).toBe(2);
  });

  it('takes a new key when the stake changes', async () => {
    renderSlip();
    await press();
    useSlipStore.getState().setStake('20.00');
    await press();
    expect(new Set(keys).size).toBe(2);
  });
});

describe('bet slip: what it cannot place', () => {
  it('asks for no match while it is empty', async () => {
    renderSlip();
    await waitFor(() => {
      expect(urls.some((url) => url.startsWith('/api/player/me'))).toBe(true);
    });
    expect(urls.filter((url) => url.startsWith('/api/demo/match'))).toEqual([]);
  });

  it('says why two picks cannot be placed, and sends nothing', async () => {
    pick('match_winner', 'home', '1.80');
    pick('total_goals', 'over', '1.90');
    renderSlip();
    expect(await screen.findByText(en.slip.oneSelection)).toBeInTheDocument();
    expect(placeButton()).toBeDisabled();
  });
});
