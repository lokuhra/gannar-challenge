import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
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
