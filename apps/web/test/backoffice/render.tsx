import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import { getMessages, type Locale } from 'i18n';

export function renderPageReturning(
  ui: ReactElement,
  locale: Locale = 'en',
): { unmount: () => void } {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <NextIntlClientProvider locale={locale} messages={getMessages(locale)} timeZone="UTC">
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

export function renderPage(ui: ReactElement, locale: Locale = 'en'): void {
  renderPageReturning(ui, locale);
}

/** Picks an option of a Radix select: opens the trigger named by `label`, then clicks the option. */
export async function choose(
  label: string,
  option: string,
  scope: Pick<typeof screen, 'getByLabelText'> = screen,
): Promise<void> {
  await userEvent.click(scope.getByLabelText(label));
  await userEvent.click(await screen.findByRole('option', { name: option }));
}
