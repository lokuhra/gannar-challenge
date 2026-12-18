import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { getMessages } from 'i18n';
import { AppShell } from '../components/app-shell';

vi.mock('next/navigation', () => ({
  usePathname: () => '/backoffice/players',
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

function renderShell(locale: 'en' | 'es' | 'pt'): void {
  render(
    <NextIntlClientProvider locale={locale} messages={getMessages(locale)}>
      <QueryClientProvider client={new QueryClient()}>
        <AppShell section="backoffice">
          <p>content</p>
        </AppShell>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

vi.stubGlobal(
  'fetch',
  vi.fn(() => Promise.resolve(Response.json({ username: 'operator', role: 'operator' }))),
);

describe('AppShell', () => {
  it('shows the permanent demo banner in the active locale', () => {
    renderShell('es');
    expect(screen.getByRole('note')).toHaveTextContent(getMessages('es').demoBanner.text);
  });

  it('marks the current back office page in the navigation', () => {
    renderShell('en');
    const links = screen.getAllByRole('link', { name: getMessages('en').nav.players });
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(link).toHaveAttribute('aria-current', 'page');
  });

  it('renders the page content and the locale switcher', () => {
    renderShell('pt');
    expect(screen.getByText('content')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: getMessages('pt').locale.pt })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: getMessages('pt').account.operatorMenu }),
    ).toBeInTheDocument();
  });
});

describe('AppShell cross links', () => {
  it('points the play and back office entries at the other host when URLs are given', () => {
    render(
      <NextIntlClientProvider locale="en" messages={getMessages('en')}>
        <QueryClientProvider client={new QueryClient()}>
          <AppShell
            section="backoffice"
            crossLinks={{
              playUrl: 'https://play.example.org/',
              backofficeUrl: 'https://bo.example.org/backoffice',
            }}
          >
            <p>content</p>
          </AppShell>
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );
    const play = screen.getAllByRole('link', { name: getMessages('en').nav.play });
    for (const link of play) expect(link).toHaveAttribute('href', 'https://play.example.org/');
    const overview = screen.getAllByRole('link', { name: getMessages('en').nav.overview });
    for (const link of overview) expect(link).toHaveAttribute('href', '/backoffice');
  });
});
