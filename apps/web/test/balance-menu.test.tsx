import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages, type Locale } from 'i18n';
import { BalancePill } from '../features/account/balance-pill';

// T105: the header balance menu looks like gannar.com's currency menu (design/gannar/reference-currency-menu.png, not part of the public copy).

const en = getMessages('en');
const wallet = {
  playerId: 'web-abc',
  currency: 'USD',
  total: '1000.00',
  held: '10.00',
  available: '990.00',
};
let calls: string[] = [];
let topup: Record<string, unknown>;

function fakeFetch(url: string, init?: RequestInit): Promise<Response> {
  calls.push(`${init?.method ?? 'GET'} ${url}`);
  if (url === '/api/player/me')
    return Promise.resolve(Response.json({ username: 'Guest abc123', balance: wallet }));
  if (url === '/api/demo/wallet') return Promise.resolve(Response.json(wallet));
  if (url === '/api/player/topup') return Promise.resolve(Response.json(topup));
  return Promise.resolve(Response.json({}));
}

function renderPill(locale: Locale = 'en'): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <NextIntlClientProvider locale={locale} messages={getMessages(locale)} timeZone="UTC">
      <QueryClientProvider client={client}>
        <BalancePill />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

async function openPanel(
  user: ReturnType<typeof userEvent.setup>,
  locale: Locale = 'en',
): Promise<HTMLElement> {
  const name = new RegExp(getMessages(locale).account.balanceMenu);
  const trigger = await screen.findByRole('button', { name });
  await waitFor(() => {
    expect(trigger).toHaveTextContent('990');
  });
  await user.click(trigger);
  return screen.findByRole('dialog', { name: getMessages(locale).account.balanceMenu });
}

const unavailableRows = (panel: HTMLElement): HTMLElement[] =>
  within(within(panel).getByRole('list', { name: en.account.noBalance })).queryAllByRole(
    'listitem',
  );

beforeEach(() => {
  calls = [];
  topup = { outcome: 'NOT_NEEDED', amount: '0.00', balance: wallet };
  vi.stubGlobal('fetch', vi.fn(fakeFetch));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('currency menu (T105)', () => {
  it('opens on the search field, with the USD demo wallet selected and nothing lost', async () => {
    const user = userEvent.setup();
    renderPill();
    const panel = await openPanel(user);
    expect(within(panel).getByRole('searchbox', { name: en.account.searchCurrency })).toHaveFocus();
    const selected = within(panel).getByRole('list', { name: en.account.selected });
    const row = within(selected).getByRole('listitem');
    expect(row).toHaveAttribute('aria-current', 'true');
    expect(row).toHaveTextContent('USD');
    expect(row).toHaveTextContent(en.account.currencies.USD);
    expect(row).toHaveTextContent('$990.00');
    for (const [term, value] of [
      [en.account.total, '$1,000.00'],
      [en.account.held, '$10.00'],
      [en.account.available, '$990.00'],
    ] as const) {
      expect(within(panel).getByText(term).nextSibling).toHaveTextContent(value);
    }
  });

  it('lists the other currencies of the reference as unavailable, with a zero in each format', async () => {
    const user = userEvent.setup();
    renderPill();
    const panel = await openPanel(user);
    const rows = unavailableRows(panel);
    const expected = [
      ['USDT', '0.00 USDT'],
      ['USDC', '0.00 USDC'],
      ['BOB', 'Bs 0.00'],
      ['BRL', 'R$0.00'],
      ['COP', 'COP 0'],
      ['MXN', 'MXN 0.00'],
    ] as const;
    expect(rows).toHaveLength(expected.length);
    rows.forEach((row, index) => {
      const [code, amount] = expected[index] ?? ['', ''];
      expect(row).toHaveAttribute('aria-disabled', 'true');
      expect(row).toHaveTextContent(code);
      expect(row.textContent).toContain(amount);
      expect(within(row).queryByRole('button')).toBeNull();
    });
    expect(within(panel).getByText(en.account.notInDemo)).toBeInTheDocument();
  });

  it('writes the decimals of the active language', async () => {
    const user = userEvent.setup();
    renderPill('es');
    const panel = await openPanel(user, 'es');
    expect(panel.textContent).toContain('Bs 0,00');
    expect(panel.textContent).toContain('0,00 USDT');
  });
});

describe('currency menu actions (T105)', () => {
  it('search filters by code or name, ignoring case and accents, and says when nothing matches', async () => {
    const user = userEvent.setup();
    renderPill();
    const panel = await openPanel(user);
    const search = within(panel).getByRole('searchbox');
    await user.type(search, 'peso');
    expect(unavailableRows(panel).map((row) => row.textContent)).toEqual([
      expect.stringContaining('COP'),
      expect.stringContaining('MXN'),
    ]);
    expect(within(panel).queryByRole('list', { name: en.account.selected })).toBeNull();
    await user.clear(search);
    await user.type(search, 'usd');
    expect(within(panel).getByRole('list', { name: en.account.selected })).toBeInTheDocument();
    expect(unavailableRows(panel)).toHaveLength(2); // USDT, USDC
    await user.clear(search);
    await user.type(search, 'zzz');
    expect(within(panel).getByText(en.account.noCurrency)).toBeInTheDocument();
  });

  it('the footer button tops up the demo balance and shows the server answer', async () => {
    const user = userEvent.setup();
    topup = { outcome: 'TOPPED_UP', amount: '800.00', balance: wallet };
    renderPill();
    const panel = await openPanel(user);
    await user.click(within(panel).getByRole('button', { name: en.account.resetBalance }));
    await waitFor(() => {
      expect(within(panel).getByRole('status')).toHaveTextContent('Balance back to $1,000.00');
    });
    expect(calls).toContain('POST /api/player/topup');
  });

  it('the cashier button does the same top-up and opens the menu with the answer', async () => {
    const user = userEvent.setup();
    topup = { outcome: 'COOLDOWN', amount: '0.00', balance: wallet, retryAfterSeconds: 42 };
    renderPill();
    await user.click(await screen.findByRole('button', { name: en.account.cashierLabel }));
    const panel = await screen.findByRole('dialog', { name: en.account.balanceMenu });
    await waitFor(() => {
      expect(within(panel).getByRole('status')).toHaveTextContent('42');
    });
    expect(calls.filter((call) => call === 'POST /api/player/topup')).toHaveLength(1);
  });

  it('Escape closes the menu and gives the focus back to the balance', async () => {
    const user = userEvent.setup();
    renderPill();
    await openPanel(user);
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(screen.getByRole('button', { name: new RegExp(en.account.balanceMenu) })).toHaveFocus();
  });
});
