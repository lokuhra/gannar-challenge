import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { getMessages } from 'i18n';
import { LocaleSwitcher } from '../components/locale-switcher';
import { MarketColumns } from '../features/sportsbook/market-columns';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

const WEB_ROOT = join(import.meta.dirname, '..');

function renderIn(node: React.ReactElement): void {
  render(
    <NextIntlClientProvider locale="en" messages={getMessages('en')}>
      {node}
    </NextIntlClientProvider>,
  );
}

/** Menus, popovers, drawers and selects are what `/` shows closed: their code must not load with it (T182). */
describe('nothing closed loads its Radix code with the page (T182)', () => {
  it.each([
    'components/locale-switcher.tsx',
    'components/player-shell.tsx',
    'components/sportsbook-frame.tsx',
    'features/account/balance-pill.tsx',
    'features/account/player-account-menu.tsx',
    'features/sportsbook/market-columns.tsx',
  ])('%s imports no overlay component', (file) => {
    const source = readFileSync(join(WEB_ROOT, file), 'utf8');
    const fromUi = [...source.matchAll(/import\s*\{([^}]*)\}\s*from 'ui'/g)]
      .map((match) => match[1] ?? '')
      .join();
    expect(fromUi).not.toMatch(/DropdownMenu|Popover|Drawer|Select(?!_)/);
  });

  it('lets the bundler drop the ui components a page does not import', () => {
    const manifest = JSON.parse(
      readFileSync(join(WEB_ROOT, '../../packages/ui/package.json'), 'utf8'),
    ) as { sideEffects?: unknown };
    expect(manifest.sideEffects).toEqual(['**/*.css']);
  });
});

describe('a closed control until it is pressed (T182)', () => {
  it('leaves the focused button in place, and opens its menu by keyboard on the first item', async () => {
    const user = userEvent.setup();
    renderIn(<LocaleSwitcher />);
    const closed = screen.getByRole('button', { name: 'English' });
    await user.tab();
    expect(closed).toHaveFocus();
    await import('../components/locale-menu');
    expect(closed).toBeInTheDocument();
    await user.keyboard('{Enter}');
    const items = await screen.findAllByRole('menuitemradio');
    expect(items).toHaveLength(3);
    await waitFor(() => {
      expect(items[0]).toHaveFocus();
    });
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'English' })).toHaveFocus();
    });
  });

  it('opens on a first press that nothing preceded', async () => {
    renderIn(<LocaleSwitcher />);
    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(await screen.findByRole('menu')).toBeInTheDocument();
  });

  it('shows the chosen market in a closed combobox and lists the options on the first press', async () => {
    renderIn(
      <MarketColumns
        options={[
          { market: 'match_winner', line: undefined, group: 'main' },
          { market: 'btts', line: undefined, group: 'main' },
        ]}
        columns={['match_winner', 'btts']}
        onChange={vi.fn()}
      />,
    );
    const [first] = screen.getAllByRole('combobox');
    expect(first).toHaveAttribute('aria-expanded', 'false');
    const chosen = first?.textContent;
    expect(chosen).not.toBe('');
    fireEvent.click(first as HTMLElement);
    expect(await screen.findAllByRole('option')).toHaveLength(2);
    expect(screen.getByRole('option', { selected: true })).toHaveTextContent(chosen ?? '');
  });
});
