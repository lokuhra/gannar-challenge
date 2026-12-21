import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { getMessages } from 'i18n';
import { PlayerShell } from '../components/player-shell';
import { BackofficeAccountMenu } from '../features/account/backoffice-account-menu';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

const en = getMessages('en');
const ICONS = resolve(__dirname, '../../../design/gannar/icons');
// design/gannar/icons is not part of the public copy: the exact-match tests run only where the folder exists
const itWithIcons = existsSync(ICONS) ? it : it.skip;

/** The design file, parsed to a DOM node, so attribute order does not matter. */
function designNode(file: string): Element {
  const holder = document.createElement('div');
  holder.innerHTML = readFileSync(resolve(ICONS, file), 'utf8').trim();
  const node = holder.firstElementChild;
  if (!node) throw new Error(`${file} is empty`);
  return node;
}

function renderWithProviders(ui: React.ReactElement): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(Response.json({ username: 'viewer', role: 'viewer' }))),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

describe('GANNAR icons (T41e)', () => {
  itWithIcons('both hamburger buttons render exactly design/gannar/icons/menu.svg', () => {
    renderWithProviders(
      <PlayerShell>
        <p>content</p>
      </PlayerShell>,
    );
    const expected = designNode('menu.svg');
    for (const name of [en.menu.open, en.menu.toggleRail]) {
      const svg = screen.getByRole('button', { name, hidden: true }).querySelector('svg');
      expect(svg?.isEqualNode(expected)).toBe(true);
    }
  });

  itWithIcons('player account trigger renders user-avatar.html followed by the chevron', () => {
    renderWithProviders(
      <PlayerShell>
        <p>content</p>
      </PlayerShell>,
    );
    const trigger = screen.getByRole('button', { name: en.account.menuLabel });
    expect(trigger.firstElementChild?.isEqualNode(designNode('user-avatar.html'))).toBe(true);
    expect(trigger.lastElementChild?.tagName.toLowerCase()).toBe('svg');
  });

  itWithIcons(
    'back office account trigger renders user-avatar.html followed by the chevron',
    () => {
      renderWithProviders(<BackofficeAccountMenu />);
      const trigger = screen.getByRole('button', { name: en.account.operatorMenu });
      expect(trigger.firstElementChild?.isEqualNode(designNode('user-avatar.html'))).toBe(true);
      expect(trigger.lastElementChild?.tagName.toLowerCase()).toBe('svg');
    },
  );
});
