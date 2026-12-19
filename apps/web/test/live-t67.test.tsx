import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DemoMatch } from 'contracts';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from 'i18n';
import { SlipPanel } from '../features/betting/slip-panel';
import { useSlipStore } from '../features/betting/slip-store';
import { LIVE_REFRESH_MS, bettingKeys, useMatchById } from '../features/betting/use-betting';
import { useOddsFlash } from '../features/sportsbook/use-odds-flash';

// T67 lane B: the pieces that do not wait for lane A's new fields (D927): live refresh that pauses with the tab,
// odds that flash when they change, and the slip asking to accept new odds.
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

const en = getMessages('en');
const matchWith = (odds: string): DemoMatch => ({
  matchId: 'E-1',
  homeTeam: 'Lions',
  awayTeam: 'Tigers',
  startsAt: '2026-12-18T20:00:00.000Z',
  isLive: false,
  phase: 'PRE',
  asOf: '2026-12-18T19:00:00.000Z',
  markets: [
    {
      market: 'match_winner',
      isLive: false,
      isSuspended: false,
      selections: [
        { selectionId: 'home', label: 'home', odds },
        { selectionId: 'away', label: 'away', odds: '3.00' },
      ],
    },
  ],
});

function Wrapper({
  client,
  children,
}: {
  client: QueryClient;
  children: ReactElement;
}): ReactElement {
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </NextIntlClientProvider>
  );
}

describe('odds flash', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('says up or down for a moment after a change, and nothing on the first render or an equal price', () => {
    const { result, rerender } = renderHook(({ odds }) => useOddsFlash(odds), {
      initialProps: { odds: '2.00' },
    });
    expect(result.current).toBeNull();
    rerender({ odds: '2.00' });
    expect(result.current).toBeNull();
    rerender({ odds: '2.10' });
    expect(result.current).toBe('up');
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(result.current).toBeNull();
    rerender({ odds: '1.95' });
    expect(result.current).toBe('down');
  });
});

describe('live refresh', () => {
  let fetches = 0;
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fetches = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        fetches += 1;
        return Promise.resolve(Response.json(matchWith('2.00')));
      }),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  });

  function Probe(): ReactElement {
    useMatchById('E-1');
    return <p>probe</p>;
  }
  const hide = (hidden: boolean): void => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: hidden ? 'hidden' : 'visible',
    });
    document.dispatchEvent(new Event('visibilitychange'));
  };

  it('refetches every few seconds while the tab is visible and stops while it is hidden', async () => {
    const client = new QueryClient();
    render(
      <Wrapper client={client}>
        <Probe />
      </Wrapper>,
    );
    await waitFor(() => {
      expect(fetches).toBe(1);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LIVE_REFRESH_MS * 2 + 100);
    });
    expect(fetches).toBeGreaterThanOrEqual(3);
    hide(true);
    const before = fetches;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LIVE_REFRESH_MS * 4);
    });
    expect(fetches).toBe(before);
    hide(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LIVE_REFRESH_MS + 100);
    });
    expect(fetches).toBeGreaterThan(before);
  });
});

describe('slip: odds changed, accept?', () => {
  beforeEach(() => {
    useSlipStore.getState().clear();
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          url.startsWith('/api/player/me')
            ? Response.json({
                username: 'player1',
                balance: {
                  playerId: 'player1',
                  currency: 'USD',
                  total: '1000.00',
                  held: '0.00',
                  available: '1000.00',
                },
              })
            : Response.json(matchWith('2.30')),
        ),
      ),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('asks to accept new odds, blocks Place bet until accepted, then shows the new price', async () => {
    const client = new QueryClient();
    client.setQueryData(bettingKeys.match('E-1'), matchWith('2.30'));
    useSlipStore.getState().toggle({
      eventId: 'E-1',
      market: 'match_winner',
      selectionId: 'home',
      label: 'home',
      odds: '2.30',
      isLive: false,
      startsAt: '2026-12-18T20:00:00.000Z',
    });
    render(
      <Wrapper client={client}>
        <SlipPanel />
      </Wrapper>,
    );
    const place = await screen.findByRole('button', { name: en.slip.place });
    expect(place).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    act(() => {
      client.setQueryData(bettingKeys.match('E-1'), matchWith('2.50'));
    });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(en.slip.oddsChanged);
    expect(alert).toHaveTextContent('2.30');
    expect(alert).toHaveTextContent('2.50');
    expect(screen.getByRole('button', { name: en.slip.place })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: en.slip.acceptOdds }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: en.slip.place })).toBeEnabled();
    expect(useSlipStore.getState().selections[0]?.odds).toBe('2.50');
  });
});
