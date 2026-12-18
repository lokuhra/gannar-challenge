import { describe, expect, it } from 'vitest';
import { formatDateTime, formatMoneyForLocale, formatOddsForLocale, isLocale } from '../src';

const nbsp = '\u00a0';

describe('formatters use Intl per locale', () => {
  it('formats money with the locale separators and the currency', () => {
    expect(formatMoneyForLocale('1234.50', 'USD', 'en')).toBe('$1,234.50');
    expect(formatMoneyForLocale('1234.50', 'USD', 'es')).toBe(`1234,50${nbsp}US$`);
    expect(formatMoneyForLocale('1234.50', 'BRL', 'pt')).toBe(`R$${nbsp}1.234,50`);
  });

  it('keeps full precision for amounts above 2^53 (no float path)', () => {
    expect(formatMoneyForLocale('999999999999.99', 'USD', 'en')).toBe('$999,999,999,999.99');
  });

  it('formats odds with two decimals and the locale decimal separator', () => {
    expect(formatOddsForLocale('2.3', 'en')).toBe('2.30');
    expect(formatOddsForLocale('2.3', 'es')).toBe('2,30');
    expect(formatOddsForLocale('1250.5', 'pt')).toBe('1.250,50');
  });

  it('formats dates per locale in an explicit time zone', () => {
    const iso = '2026-12-17T15:04:00Z';
    expect(formatDateTime(iso, 'en', 'UTC')).toBe('Dec 17, 2026, 3:04 PM');
    expect(formatDateTime(iso, 'es', 'UTC')).toContain('17 dic 2026');
    expect(formatDateTime(iso, 'pt', 'UTC')).toContain('17 de dez. de 2026');
  });

  it('recognises supported locales', () => {
    expect(isLocale('pt')).toBe(true);
    expect(isLocale('fr')).toBe(false);
  });
});
