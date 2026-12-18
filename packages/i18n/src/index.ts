import en from '../messages/en.json' with { type: 'json' };
import es from '../messages/es.json' with { type: 'json' };
import pt from '../messages/pt.json' with { type: 'json' };

export const LOCALES = ['en', 'es', 'pt'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';
/** Cookie that persists the locale choice in the player front and the back office. */
export const LOCALE_COOKIE = 'gannar-locale';

/** Stable market keys the demo API sends in `DemoMatch.markets[].market` (D902). */
export const MARKET_KEYS = [
  'match_winner',
  'double_chance',
  'draw_no_bet',
  'total_goals',
  'both_teams_to_score',
] as const;

/** Stable selection keys the demo API sends in `DemoMatch.markets[].selections[].label` (D902). */
export const SELECTION_KEYS = [
  'home',
  'draw',
  'away',
  'home_or_draw',
  'home_or_away',
  'draw_or_away',
  'over',
  'under',
  'yes',
  'no',
] as const;

export type Messages = typeof en;

const MESSAGES: Record<Locale, Messages> = { en, es, pt };

export function getMessages(locale: Locale): Messages {
  return MESSAGES[locale];
}

export function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}

/** Decimal-string amount formatted with `Intl`. The string goes to Intl as is: no float path. */
export function formatMoneyForLocale(amount: string, currency: string, locale: Locale): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(
    amount as `${number}`,
  );
}

/** Decimal odds ("2.3" -> "2.30", "2,30" in es/pt). */
export function formatOddsForLocale(odds: string, locale: Locale): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(odds as `${number}`);
}

/** ISO instant formatted per locale. Pass a time zone for deterministic output. */
export function formatDateTime(iso: string, locale: Locale, timeZone?: string): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    ...(timeZone ? { timeZone } : {}),
  }).format(new Date(iso));
}
