import type { Locale } from 'i18n';

/**
 * The currencies gannar.com lists next to the selected one (T105). The demo wallet is USD only: these are
 * shown as unavailable, with a zero written the way the reference writes each one. Nothing here is money.
 */
export const OTHER_CURRENCIES = [
  { code: 'USDT', decimals: 2, before: '', after: ' USDT' },
  { code: 'USDC', decimals: 2, before: '', after: ' USDC' },
  { code: 'BOB', decimals: 2, before: 'Bs ', after: '', country: 'BO' },
  { code: 'BRL', decimals: 2, before: 'R$', after: '', country: 'BR' },
  { code: 'COP', decimals: 0, before: 'COP ', after: '', country: 'CO' },
  { code: 'MXN', decimals: 2, before: 'MXN ', after: '', country: 'MX' },
] as const;

export type OtherCurrency = (typeof OTHER_CURRENCIES)[number];

export function zeroOf(currency: OtherCurrency, locale: Locale): string {
  const zero = new Intl.NumberFormat(locale, {
    minimumFractionDigits: currency.decimals,
    maximumFractionDigits: currency.decimals,
  }).format(0);
  return `${currency.before}${zero}${currency.after}`;
}
