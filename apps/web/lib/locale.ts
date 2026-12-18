import { DEFAULT_LOCALE, isLocale, type Locale } from 'i18n';

function fromAcceptLanguage(header: string | null): Locale | undefined {
  if (!header) return undefined;
  for (const part of header.split(',')) {
    const primary = part.split(';')[0]?.trim().toLowerCase().split('-')[0];
    if (primary && isLocale(primary)) return primary;
  }
  return undefined;
}

/** Cookie first, then the browser's language, then English. */
export function resolveLocale(input: {
  cookieValue: string | undefined;
  acceptLanguage: string | null;
}): Locale {
  if (input.cookieValue && isLocale(input.cookieValue)) return input.cookieValue;
  return fromAcceptLanguage(input.acceptLanguage) ?? DEFAULT_LOCALE;
}
