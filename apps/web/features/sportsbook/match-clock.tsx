'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import type { DemoMatch } from 'contracts';
import { matchClock } from './model';
import { useNow } from './use-now';

/** The clock of a live match: `1H | 12:34` ticking every second, HT, or FT (T67). */
export function MatchClock({ match }: { match: DemoMatch }): ReactElement | null {
  const t = useTranslations('sportsbook');
  const ticking = match.live?.running !== false && match.phase !== 'FT' && match.phase !== 'HT';
  const now = useNow(ticking);
  const clock = matchClock(match, now);
  if (clock === null) return null;
  const text =
    clock.phase === 'HT'
      ? t('halfTime')
      : clock.phase === 'FT'
        ? t('fullTime')
        : `${t(clock.phase === '1H' ? 'period1' : 'period2')} | ${clock.text}`;
  return (
    <span className="whitespace-nowrap text-xs font-semibold tabular-nums text-foreground-alt">
      {text}
    </span>
  );
}
