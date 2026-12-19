import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages, LOCALES } from 'i18n';
import { PlayerShell } from '../components/player-shell';
import { useSlipStore } from '../features/betting/slip-store';
import { PlayerLoginPage } from '../features/player-auth/login-page';
import { safeNext } from '../features/player-auth/next-path';
import { MatchListPage } from '../features/sportsbook/match-list-page';

const push = vi.fn();
let search = '';
let pathname = '/';
vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useRouter: () => ({ refresh: vi.fn(), push }),
  useSearchParams: () => new URLSearchParams(search),
}));

const en = getMessages('en');
const balance = {
  playerId: 'p1',
  currency: 'USD',
  total: '100.00',
  held: '0.00',
  available: '100.00',
};
const match = {
  matchId: 'E-1',
  competition: 'Serie A',
  homeTeam: 'Lions',
  awayTeam: 'Tigers',
  startsAt: new Date(Date.now() + 30 * 36e5).toISOString(),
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
  ],
};
let signedIn = false;
let calls: { url: string; body?: unknown }[] = [];
let loginStatus = 200;

function fakeFetch(url: string, init?: RequestInit): Promise<Response> {
  calls.push({ url, ...(init?.body ? { body: JSON.parse(init.body as string) as unknown } : {}) });
  if (url === '/api/player/me') {
    return Promise.resolve(
      signedIn
        ? Response.json({ username: 'player1', balance })
        : Response.json({ code: 'UNAUTHORIZED', message: 'x', requestId: 'r' }, { status: 401 }),
    );
  }
  if (url === '/api/player/login') {
    if (loginStatus === 200) signedIn = true;
    return Promise.resolve(
      loginStatus === 200
        ? Response.json({ username: 'player1', balance })
        : Response.json(
            { code: 'UNAUTHORIZED', message: 'x', requestId: 'r' },
            { status: loginStatus },
          ),
    );
  }
  if (url === '/api/player/logout') {
    signedIn = false;
    return Promise.resolve(Response.json({ ok: true }));
  }
  if (url === '/api/demo/matches') return Promise.resolve(Response.json([match]));
  if (url === '/api/demo/wallet') return Promise.resolve(Response.json(balance));
  if (url.startsWith('/api/demo/bets')) return Promise.resolve(Response.json([]));
  return Promise.resolve(new Response('{}', { status: 404 }));
}

function renderUi(ui: ReactElement, locale: 'en' | 'es' | 'pt' = 'en'): void {
  render(
    <NextIntlClientProvider locale={locale} messages={getMessages(locale)}>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        {ui}
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  signedIn = false;
  loginStatus = 200;
  calls = [];
  search = '';
  pathname = '/';
  push.mockReset();
  useSlipStore.getState().clear();
  vi.stubGlobal('fetch', vi.fn(fakeFetch));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('safeNext (T55)', () => {
  it.each([
    ['/match/E-1', '/match/E-1'],
    ['/', '/'],
    ['//evil.example', '/'],
    ['https://evil.example', '/'],
    ['/\\evil.example', '/'],
    ['/login', '/'],
    [null, '/'],
    ['', '/'],
  ])('%s -> %s', (input, expected) => {
    expect(safeNext(input)).toBe(expected);
  });
});

describe('player login page (T55)', () => {
  it('has a form, a Demo accounts box with player1..player5 and the password, and no sign-up link', () => {
    renderUi(<PlayerLoginPage />);
    expect(
      screen.getByRole('heading', { level: 1, name: en.playerLogin.title }),
    ).toBeInTheDocument();
    const box = screen.getByRole('region', { name: en.playerLogin.demoAccounts });
    for (const n of [1, 2, 3, 4, 5]) expect(box).toHaveTextContent(`player${String(n)}`);
    expect(box).toHaveTextContent('player-demo');
    expect(screen.queryByRole('link', { name: /sign.?up|register|regist|cadastr/i })).toBeNull();
  });

  it('logs in and goes back to the page the player came from', async () => {
    search = 'next=%2Fmatch%2FE-1';
    renderUi(<PlayerLoginPage />);
    await userEvent.type(screen.getByLabelText(en.playerLogin.username), 'player1');
    await userEvent.type(screen.getByLabelText(en.playerLogin.password), 'player-demo');
    await userEvent.click(screen.getByRole('button', { name: en.playerLogin.submit }));
    await waitFor(() => {
      expect(push).toHaveBeenCalledWith('/match/E-1');
    });
    expect(calls).toContainEqual({
      url: '/api/player/login',
      body: { username: 'player1', password: 'player-demo' },
    });
  });

  it('never redirects to another site', async () => {
    search = 'next=%2F%2Fevil.example';
    renderUi(<PlayerLoginPage />);
    await userEvent.type(screen.getByLabelText(en.playerLogin.username), 'player1');
    await userEvent.type(screen.getByLabelText(en.playerLogin.password), 'player-demo');
    await userEvent.click(screen.getByRole('button', { name: en.playerLogin.submit }));
    await waitFor(() => {
      expect(push).toHaveBeenCalledWith('/');
    });
  });

  it('a wrong password shows one message, keeps the page and does not redirect', async () => {
    loginStatus = 401;
    renderUi(<PlayerLoginPage />);
    await userEvent.type(screen.getByLabelText(en.playerLogin.username), 'player1');
    await userEvent.type(screen.getByLabelText(en.playerLogin.password), 'nope');
    await userEvent.click(screen.getByRole('button', { name: en.playerLogin.submit }));
    expect(await screen.findByRole('alert')).toHaveTextContent(en.playerLogin.invalid);
    expect(push).not.toHaveBeenCalled();
  });

  it('too many attempts say so (429)', async () => {
    loginStatus = 429;
    renderUi(<PlayerLoginPage />);
    await userEvent.type(screen.getByLabelText(en.playerLogin.username), 'player1');
    await userEvent.type(screen.getByLabelText(en.playerLogin.password), 'x');
    await userEvent.click(screen.getByRole('button', { name: en.playerLogin.submit }));
    expect(await screen.findByRole('alert')).toHaveTextContent(en.playerLogin.rateLimited);
  });

  it.each(LOCALES)('the page is written in %s', (locale) => {
    renderUi(<PlayerLoginPage />, locale);
    expect(
      screen.getByRole('heading', { level: 1, name: getMessages(locale).playerLogin.title }),
    ).toBeInTheDocument();
  });
});

describe('header and gate without a session (T55)', () => {
  it('shows Log in instead of the balance and the account menu', async () => {
    renderUi(
      <PlayerShell>
        <p>content</p>
      </PlayerShell>,
    );
    const link = await screen.findByRole('link', { name: en.playerLogin.logIn });
    expect(link).toHaveAttribute('href', '/login?next=%2F');
    expect(screen.queryByRole('button', { name: en.account.menuLabel })).toBeNull();
    expect(screen.queryByRole('button', { name: new RegExp(en.account.balanceMenu) })).toBeNull();
  });

  it('shows the balance and the account menu with a session, and logout is in the menu', async () => {
    signedIn = true;
    renderUi(
      <PlayerShell>
        <p>content</p>
      </PlayerShell>,
    );
    expect(
      await screen.findByRole('button', { name: new RegExp(en.account.balanceMenu) }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: en.playerLogin.logIn })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: en.account.menuLabel }));
    expect(await screen.findByText('player1')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('menuitem', { name: en.nav.signOut }));
    await waitFor(() => {
      expect(calls.some((call) => call.url === '/api/player/logout')).toBe(true);
    });
  });

  it('picking an odd without a session goes to login and comes back to the same page', async () => {
    pathname = '/live';
    renderUi(<MatchListPage scope="all" />);
    const odds = await screen.findAllByRole('button', { name: /2\.30/ });
    await userEvent.click(odds[0] as HTMLElement);
    expect(push).toHaveBeenCalledWith('/login?next=%2Flive');
    expect(useSlipStore.getState().selections).toHaveLength(0);
  });

  it('picking an odd with a session fills the slip and does not redirect', async () => {
    signedIn = true;
    renderUi(<MatchListPage scope="all" />);
    await waitFor(() => {
      expect(calls.some((call) => call.url === '/api/player/me')).toBe(true);
    });
    const odds = await screen.findAllByRole('button', { name: /2\.30/ });
    await userEvent.click(odds[0] as HTMLElement);
    await waitFor(() => {
      expect(useSlipStore.getState().selections).toHaveLength(1);
    });
    expect(push).not.toHaveBeenCalled();
  });
});
