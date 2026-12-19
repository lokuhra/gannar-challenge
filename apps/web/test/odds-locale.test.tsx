import { renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { getMessages, type Locale } from 'i18n';
import { useOddsText } from '../features/betting/format-odds';

function oddsIn(locale: Locale, odds: string): string {
  const wrapper = ({ children }: { children: ReactNode }): ReactNode => (
    <NextIntlClientProvider locale={locale} messages={getMessages(locale)}>
      {children}
    </NextIntlClientProvider>
  );
  const { result } = renderHook(() => useOddsText(), { wrapper });
  return result.current(odds);
}

describe('useOddsText: prices use the separator of the language, like money does (T71)', () => {
  it('keeps the point in English and uses the comma in Spanish and Portuguese', () => {
    expect(oddsIn('en', '1.56')).toBe('1.56');
    expect(oddsIn('es', '1.56')).toBe('1,56');
    expect(oddsIn('pt', '1.56')).toBe('1,56');
  });
  it('always shows two decimals and never rounds through a float', () => {
    expect(oddsIn('es', '2.3')).toBe('2,30');
    expect(oddsIn('en', '999.99')).toBe('999.99');
  });
});
