import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getMessages, type Locale } from 'i18n';
import { BetsPage } from '../features/account/bets-page';

// T137: a visitor on "my bets" is asked to log in instead of waiting forever for bets.

vi.mock('next/navigation', () => ({ usePathname: () => '/bets' }));

function renderAsVisitor(locale: Locale): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(Response.json({ authenticated: false }))),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <NextIntlClientProvider locale={locale} messages={getMessages(locale)} timeZone="UTC">
      <QueryClientProvider client={client}>
        <BetsPage />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('my bets as a visitor (T137)', () => {
  it.each(['en', 'es', 'pt'] as const)('asks to log in (%s)', async (locale) => {
    const messages = getMessages(locale);
    renderAsVisitor(locale);
    expect(await screen.findByText(messages.account.betsLogin)).toBeVisible();
    expect(screen.getByRole('link', { name: messages.playerLogin.logIn })).toHaveAttribute(
      'href',
      expect.stringContaining('next='),
    );
    expect(screen.queryByText(messages.common.loading)).toBeNull();
  });
});
