import type { Locale } from 'i18n';

/** Day-first locales; English is month-first. The shown text follows the UI language, not the browser's. */
const DAY_FIRST: Record<Locale, boolean> = { en: false, es: true, pt: true };

const ISO_LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const TYPED = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/;

const two = (n: number): string => String(n).padStart(2, '0');

/** `YYYY-MM-DDTHH:mm` (the value the filters keep) to the text shown in the UI language. */
export function formatLocalDateTime(value: string, locale: Locale): string {
  const parts = ISO_LOCAL.exec(value)?.slice(1);
  if (parts?.length !== 5) return '';
  const [year, month, day, hour, minute] = parts as [string, string, string, string, string];
  const date = DAY_FIRST[locale] ? `${day}/${month}` : `${month}/${day}`;
  return `${date}/${year} ${hour}:${minute}`;
}

/** Typed text to `YYYY-MM-DDTHH:mm`; `undefined` when it is not a real date in that language's order. */
export function parseLocalDateTime(text: string, locale: Locale): string | undefined {
  const match = TYPED.exec(text.trim());
  if (!match) return undefined;
  const [a = '', b = '', y = '', h = '0', min = '0'] = match.slice(1);
  const day = Number(DAY_FIRST[locale] ? a : b);
  const month = Number(DAY_FIRST[locale] ? b : a);
  const year = Number(y);
  const hour = Number(h);
  const minute = Number(min);
  const probe = new Date(Date.UTC(year, month - 1, day));
  const real =
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day;
  if (!real || hour > 23 || minute > 59) return undefined;
  return `${String(year).padStart(4, '0')}-${two(month)}-${two(day)}T${two(hour)}:${two(minute)}`;
}
