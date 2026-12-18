'use client';

import { useLocale } from 'next-intl';
import { DEFAULT_LOCALE, formatDateTime, formatMoneyForLocale, isLocale, type Locale } from 'i18n';

export interface Formatters {
  locale: Locale;
  money: (amount: string, currency: string) => string;
  dateTime: (iso: string) => string;
  number: (value: number, maximumFractionDigits?: number) => string;
}

const numberFormats = new Map<string, Intl.NumberFormat>();

/** One `Intl.NumberFormat` per locale and precision, built once and reused. */
function numberFormat(locale: Locale, maximumFractionDigits: number): Intl.NumberFormat {
  const key = `${locale}:${String(maximumFractionDigits)}`;
  let format = numberFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, { maximumFractionDigits });
    numberFormats.set(key, format);
  }
  return format;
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
      numberFormat(locale, maximumFractionDigits).format(value),
  };
}
