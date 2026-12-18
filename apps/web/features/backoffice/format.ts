'use client';

import { useLocale } from 'next-intl';
import { DEFAULT_LOCALE, formatDateTime, formatMoneyForLocale, isLocale, type Locale } from 'i18n';

export interface Formatters {
  locale: Locale;
  money: (amount: string, currency: string) => string;
  dateTime: (iso: string) => string;
  number: (value: number, maximumFractionDigits?: number) => string;
}

/** Money and instants go through `Intl` in the active locale, never through manual formatting. */
export function useFormatters(): Formatters {
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  return {
    locale,
    money: (amount, currency) => formatMoneyForLocale(amount, currency, locale),
    dateTime: (iso) => formatDateTime(iso, locale),
    number: (value, maximumFractionDigits = 0) =>
      new Intl.NumberFormat(locale, { maximumFractionDigits }).format(value),
  };
}
