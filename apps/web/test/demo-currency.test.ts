import { formatMoneyForLocale } from 'i18n';
import { describe, expect, it } from 'vitest';
import { DEMO_CURRENCY } from '../lib/player/session';

// T52 (D133): demo wallets are USD; the dollar sign follows the UI locale through Intl.
describe('demo currency', () => {
  it('is USD', () => {
    expect(DEMO_CURRENCY).toBe('USD');
  });

  it.each([
    ['en', '$1,000.00'],
    ['es', 'US$'],
    ['pt', 'US$'],
  ] as const)('formats a demo amount in %s with a dollar sign', (locale, expected) => {
    const text = formatMoneyForLocale('1000.00', DEMO_CURRENCY, locale);
    expect(text).toContain(expected.startsWith('$') ? expected : '$');
    expect(text).not.toContain('€');
  });
});
