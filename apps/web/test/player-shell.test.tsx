import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages, type Locale } from 'i18n';
import { PlayerShell } from '../components/player-shell';
import { useOpenBetsStore } from '../features/betting/open-bets-store';
import { useSlipStore } from '../features/betting/slip-store';

const push = vi.fn();
const refresh = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ refresh, push }),
}));

const en = getMessages('en');
const wallet = {
  playerId: 'web-abc',
  currency: 'USD',
  total: '1000.00',
  held: '10.00',
  available: '990.00',
};
const bets = [
  {
    reserveId: 'W-2',
    state: 'DEBITED',
    currency: 'USD',
    stake: '10.00',
    potentialPayout: '23.00',
    payout: null,
    settleResult: null,
    selections: [{ eventId: 'E-1', market: 'match_winner', odds: '2.30', isLive: false }],
    createdAt: '2026-12-18T10:00:00.000Z',
  },
  {
    reserveId: 'W-1',
    state: 'SETTLED',
    currency: 'USD',
    stake: '5.00',
    potentialPayout: '10.00',
    payout: '10.00',
    settleResult: 'WON',
    selections: [{ eventId: 'E-1', market: 'total_goals', odds: '2.00', isLive: false }],
    createdAt: '2026-12-18T09:00:00.000Z',
  },
];
let calls: string[] = [];
let topup: Record<string, unknown> = { outcome: 'NOT_NEEDED', amount: '0.00', balance: wallet };
const assign = vi.fn();

function fakeFetch(url: string, init?: RequestInit): Promise<Response> {
  calls.push(`${init?.method ?? 'GET'} ${url}`);
  if (url === '/api/player/me') {
    return Promise.resolve(Response.json({ username: 'Guest abc123', balance: wallet }));
  }
  if (url === '/api/demo/wallet') return Promise.resolve(Response.json(wallet));
  if (url.startsWith('/api/demo/bets')) return Promise.resolve(Response.json(bets));
  if (url === '/api/player/topup') return Promise.resolve(Response.json(topup));
  if (url === '/api/player/logout' || url === '/api/player/logout-all')
    return Promise.resolve(Response.json({ ok: true }));
  return Promise.resolve(Response.json({}));
}

function renderShell(locale: Locale = 'en'): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <NextIntlClientProvider locale={locale} messages={getMessages(locale)} timeZone="UTC">
      <QueryClientProvider client={client}>
        <PlayerShell>
          <p>content</p>
        </PlayerShell>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(fakeFetch));
  vi.stubGlobal('location', { assign });
});
afterEach(() => {
  vi.unstubAllGlobals();
  assign.mockClear();
});

describe('skip link (T53a)', () => {
  it('is the first focusable element, says Skip to matches and targets the main area', () => {
    renderShell();
    const link = screen.getByRole('link', { name: en.menu.skipToMain });
    expect(link).toHaveAttribute('href', '#main');
    expect(document.querySelector('main')).toHaveAttribute('id', 'main');
    expect(link.compareDocumentPosition(screen.getAllByRole('button')[0] as HTMLElement)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });
});

describe('player header (T41b)', () => {
  it('shows the available balance in the header pill and opens total, held and available', async () => {
    const user = userEvent.setup();
    renderShell();
    const pill = await screen.findByRole('button', { name: new RegExp(en.account.balanceMenu) });
    await waitFor(() => {
      expect(pill).toHaveTextContent('$990.00');
    });
    await user.click(pill);
    const details = await screen.findByRole('dialog');
    expect(within(details).getByText(en.account.total).nextSibling).toHaveTextContent('$1,000.00');
    expect(within(details).getByText(en.account.held).nextSibling).toHaveTextContent('$10.00');
    expect(within(details).getByText(en.account.available).nextSibling).toHaveTextContent(
      '$990.00',
    );
  });

  it('formats the balance per locale', async () => {
    renderShell('es');
    const pill = await screen.findByRole('button', {
      name: new RegExp(getMessages('es').account.balanceMenu),
    });
    await waitFor(() => {
      expect(pill).toHaveTextContent('990,00');
    });
  });

  // The cashier button exists since T105: it does the demo top-up (D943)
  it('has no search, bell or chat control (nothing is behind them)', () => {
    renderShell();
    for (const name of [/deposit/i, /search/i, /notification|bell/i, /chat/i]) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });
});

describe('account menu (T41b)', () => {
  it('account menu: demo player name, latest bets with status and result, sign out', async () => {
    const user = userEvent.setup();
    renderShell();
    await user.click(await screen.findByRole('button', { name: en.account.menuLabel }));
    const menu = await screen.findByRole('menu');
    expect(await within(menu).findByText('Guest abc123')).toBeInTheDocument();
    expect(await within(menu).findByText(en.betState.DEBITED)).toBeInTheDocument();
    expect(within(menu).getByText(en.settleResult.WON)).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: en.account.seeAll })).toHaveAttribute(
      'href',
      '/bets',
    );
    expect(calls).toContain('GET /api/demo/bets?limit=5');
  });

  it('sign out calls the server, drops the local state and starts over', async () => {
    const user = userEvent.setup();
    useSlipStore.getState().setStake('55');
    renderShell();
    await user.click(await screen.findByRole('button', { name: en.account.menuLabel }));
    await user.click(await screen.findByRole('menuitem', { name: en.nav.signOut }));
    await waitFor(() => {
      expect(calls).toContain('POST /api/player/logout');
    });
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith('/');
    });
    expect(useOpenBetsStore.getState().bets).toEqual([]);
    expect(useSlipStore.getState().stake).not.toBe('55');
  });
});

describe('demo balance and sessions in the account menu (T55a)', () => {
  const openMenu = async (user: ReturnType<typeof userEvent.setup>): Promise<void> => {
    await user.click(await screen.findByRole('button', { name: en.account.menuLabel }));
  };

  it('Reset demo balance asks the server and says nothing was needed above 500.00', async () => {
    const user = userEvent.setup();
    renderShell();
    await openMenu(user);
    await user.click(await screen.findByRole('menuitem', { name: en.account.resetBalance }));
    await waitFor(() => {
      expect(calls).toContain('POST /api/player/topup');
    });
    expect(await screen.findByRole('status')).toHaveTextContent(en.account.resetNotNeeded);
  });

  it('says how much came back after a top-up and when to try again after a cooldown', async () => {
    const user = userEvent.setup();
    topup = { outcome: 'TOPPED_UP', amount: '800.00', balance: wallet };
    renderShell();
    await openMenu(user);
    await user.click(await screen.findByRole('menuitem', { name: en.account.resetBalance }));
    expect(await screen.findByRole('status')).toHaveTextContent('Balance back to $1,000.00');
    topup = { outcome: 'COOLDOWN', amount: '0.00', balance: wallet, retryAfterSeconds: 42 };
    await user.click(await screen.findByRole('menuitem', { name: en.account.resetBalance }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('42');
    });
  });

  it('Log out everywhere ends every session of the account and starts over', async () => {
    const user = userEvent.setup();
    renderShell();
    await openMenu(user);
    await user.click(await screen.findByRole('menuitem', { name: en.account.signOutEverywhere }));
    await waitFor(() => {
      expect(calls).toContain('POST /api/player/logout-all');
    });
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith('/');
    });
  });
});

describe('side menu drawer (T41b)', () => {
  it('opens from the menu button with only real destinations and closes with Escape', async () => {
    const user = userEvent.setup();
    renderShell();
    await user.click(screen.getByRole('button', { name: en.menu.open }));
    const drawer = await screen.findByRole('dialog');
    const hrefs: [string, string][] = [
      [en.menu.football, '/'],
      [en.menu.live, '/live'],
      [en.menu.upcoming, '/upcoming'],
      [en.menu.history, '/bets'], // History is the player's bets
      [en.menu.responsibleGaming, '/responsible-gaming'],
    ];
    for (const [name, href] of hrefs) {
      const link = within(drawer).getByRole('link', { name });
      expect(link).toHaveAttribute('href', href);
      expect(link.querySelector('svg'), `${name} has an icon`).not.toBeNull(); // every row has one
    }
    // Nothing without a real page behind it (T48: no casino, search, gamification...)
    expect(within(drawer).queryByRole('link', { name: en.menu.home })).not.toBeInTheDocument();
    expect(within(drawer).queryByRole('link', { name: /back office/i })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('the sports group collapses and expands', async () => {
    const user = userEvent.setup();
    renderShell();
    await user.click(screen.getByRole('button', { name: en.menu.open }));
    const drawer = await screen.findByRole('dialog');
    const toggle = within(drawer).getByRole('button', { name: en.menu.sports });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(within(drawer).queryByRole('link', { name: en.menu.football })).not.toBeInTheDocument();
  });
});

describe('player header order (T41e)', () => {
  it('puts the language menu before the account menu so the avatar is right-most', async () => {
    renderShell();
    const locale = await screen.findByRole('button', { name: en.locale.en });
    const account = screen.getByRole('button', { name: en.account.menuLabel });
    expect(locale.compareDocumentPosition(account) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
