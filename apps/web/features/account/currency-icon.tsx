import type { ReactElement } from 'react';
import { CountryFlag } from '../../components/country-flag';
import type { OtherCurrency } from './currencies';

/** A round letter mark for the two stablecoins; the countries have their flag. */
export function CurrencyIcon({ currency }: { currency: OtherCurrency }): ReactElement {
  if ('country' in currency) return <CountryFlag code={currency.country} className="size-6" />;
  const tether = currency.code === 'USDT';
  return (
    <svg aria-hidden={true} focusable="false" viewBox="0 0 24 24" className="size-6 shrink-0">
      <circle cx="12" cy="12" r="12" fill={tether ? '#26a17b' : '#2775ca'} />
      <path
        d={
          tether
            ? 'M7 7h10M12 7v11M7.5 11.5c2.5 1.4 6.5 1.4 9 0'
            : 'M15 9c-.6-.9-1.7-1.4-3-1.4-1.700 0-3 .9-3 2.200 0 3 6 1.500 6 4.400 0 1.300-1.300 2.200-3 2.200-1.400 0-2.600-.6-3.100-1.600M12 6v1.600M12 16.400V18'
        }
        fill="none"
        stroke="#ffffff"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}
