import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages, type Locale } from 'i18n';
import { LocaleSwitcher } from '../components/locale-switcher';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));

function renderSwitcher(locale: Locale): void {
  render(
    <NextIntlClientProvider locale={locale} messages={getMessages(locale)}>
      <LocaleSwitcher />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response('{}'))),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('locale switcher with flags (T41b)', () => {
  it.each([
    ['en', 'English'],
    ['es', 'Español'],
    ['pt', 'Português'],
  ] as const)('the closed trigger for %s is named by its language', (locale, name) => {
    renderSwitcher(locale);
    const trigger = screen.getByRole('button', { name });
    expect(trigger.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it('lists flag and name per language, checks the current one and switches the cookie', async () => {
    const user = userEvent.setup();
    renderSwitcher('es');
    await user.click(screen.getByRole('button', { name: 'Español' }));
    const items = await screen.findAllByRole('menuitemradio');
    expect(items.map((item) => item.textContent)).toEqual(['English', 'Español', 'Português']);
    for (const item of items) expect(item.querySelector('svg')).not.toBeNull();
    expect(items[1]).toBeChecked();
    expect(items[0]).not.toBeChecked();
    await user.click(within(items[2] as HTMLElement).getByText('Português'));
    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        '/api/locale',
        expect.objectContaining({ body: JSON.stringify({ locale: 'pt' }) }),
      );
    });
  });

  it('never uses emoji flags (Windows shows them as letters)', () => {
    renderSwitcher('en');
    expect(document.body.textContent).not.toMatch(/[\u{1F1E6}-\u{1F1FF}]/u);
  });
});
