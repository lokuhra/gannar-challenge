import en from '../messages/en.json' with { type: 'json' };
import es from '../messages/es.json' with { type: 'json' };
import pt from '../messages/pt.json' with { type: 'json' };

export const LOCALES = ['en', 'es', 'pt'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';
/** Cookie that persists the locale choice in the player front and the back office. */
export const LOCALE_COOKIE = 'gannar-locale';

/** Stable market family keys the demo API sends in `DemoMatch.markets[].group` (D902, T47). */
export const MARKET_KEYS = [
  'match_winner',
  'double_chance',
  'both_teams_to_score',
  'total_goals',
  'home_total_goals',
  'away_total_goals',
  'exact_goals',
  'correct_score',
  'winning_margin',
  'handicap_3way',
  'first_half_winner',
  'second_half_winner',
  'half_time_full_time',
  'first_half_total_goals',
  'second_half_total_goals',
  'both_halves_over_0_5',
  'interval_result',
  'result_at_minute',
  'first_goal',
  'last_goal',
  'corners_1x2',
  'corners_handicap_3way',
  'first_corner',
  'last_corner',
  'cards_1x2',
  'first_card',
] as const;

/** Stable selection keys the demo API sends in `DemoMatch.markets[].selections[].label` (D902, T47). Numeric and score labels are shown as they are. */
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
  'no_goal',
  'no_corner',
  'no_card',
  'other',
  '6_plus',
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
