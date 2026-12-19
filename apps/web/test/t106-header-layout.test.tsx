import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from 'i18n';
import { PageLoader } from '../components/page-loader';
import { PlayerShell } from '../components/player-shell';

// T106: header and side menu laid out like gannar.com, and its full-screen loading screen.

let pathname = '/';
vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

const en = getMessages('en');

function shell(children: React.ReactNode): React.ReactElement {
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <QueryClientProvider client={client}>
        <PlayerShell>{children}</PlayerShell>
      </QueryClientProvider>
    </NextIntlClientProvider>
  );
}
let client: QueryClient;

beforeEach(() => {
  pathname = '/';
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(Response.json({}))),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const fullScreen = (): Element | null => document.querySelector('[data-page-loader]');

describe('loading screen (T106)', () => {
  it('covers the area under the header on the first load, with the logo and a status text', () => {
    render(shell(<PageLoader />));
    const loader = fullScreen();
    expect(loader).not.toBeNull();
    expect(loader).toHaveClass('fixed');
    const status = within(loader as HTMLElement).getByRole('status', { name: en.common.loading });
    expect(status).toHaveTextContent(en.common.loading);
    expect(status.querySelector('svg')).toHaveClass('animate-spin', 'motion-reduce:animate-none');
    expect(loader?.querySelector('[data-loader-logo]')).not.toBeNull();
  });

  it('never blanks the page again after the player moved to another page, not even on the way back', () => {
    const view = render(shell(<p>list</p>));
    pathname = '/bets';
    view.rerender(shell(<PageLoader />));
    expect(fullScreen()).toBeNull();
    expect(screen.getByRole('status', { name: en.common.loading })).toBeInTheDocument();
    pathname = '/';
    view.rerender(shell(<PageLoader />));
    expect(fullScreen()).toBeNull();
  });

  it('a page that is loading again (after an error) keeps its frame', () => {
    render(shell(<PageLoader first={false} />));
    expect(fullScreen()).toBeNull();
    expect(screen.getByRole('status', { name: en.common.loading })).toBeInTheDocument();
  });
});

describe('header and side menu (T106)', () => {
  it('the demo banner and the header stick together, so the menu offset is the same after scrolling', () => {
    render(shell(<p>list</p>));
    const top = screen.getByRole('banner').parentElement;
    expect(top).toHaveClass('player-top');
    expect(top).toContainElement(screen.getByRole('note'));
  });

  it('the left block holds the menu button and the Sports switch; the logo starts the content column', () => {
    render(shell(<p>list</p>));
    const left = document.querySelector('[data-header-left]') as HTMLElement;
    expect(within(left).getByRole('button', { name: en.menu.toggleRail })).toBeInTheDocument();
    expect(within(left).getByRole('link', { name: en.menu.sportsTab })).toBeInTheDocument();
    const content = document.querySelector('[data-header-content]') as HTMLElement;
    expect(within(content).getByRole('link', { name: en.common.appName })).toBeInTheDocument();
    expect(left).not.toContainElement(content);
  });
});
