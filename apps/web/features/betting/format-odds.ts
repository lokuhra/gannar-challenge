'use client';

import { useLocale } from 'next-intl';
import { DEFAULT_LOCALE, formatOddsForLocale, isLocale } from 'i18n';

/** Decimal odds as text in the active language ("1.56" in en, "1,56" in es and pt), same as money (conventions/01). */
export function useOddsText(): (odds: string) => string {
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  return (odds) => formatOddsForLocale(odds, locale);
}
