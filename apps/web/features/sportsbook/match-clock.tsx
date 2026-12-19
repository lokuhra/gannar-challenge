'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { MATCH_CLOCK_SPEED, type DemoMatch } from 'contracts';
import { holdSeconds, monotonicNow, receivedAt } from './clock-sync';
import { formatClock, matchClock } from './model';
import { useNow, useTabVisible } from './use-now';

/** Two repaints per match second, so a late timer does not skip one. */
const REPAINT_MS = Math.floor(1000 / MATCH_CLOCK_SPEED / 2);

/** The clock of a live match: `1H | 12:34` showing every match second (T100), HT, or FT (T67). */
export function MatchClock({ match }: { match: DemoMatch }): ReactElement | null {
  const t = useTranslations('sportsbook');
  const visible = useTabVisible();
  const ticking = match.live?.running === true && match.phase !== 'FT' && match.phase !== 'HT';
  const now = useNow(ticking && visible, REPAINT_MS, monotonicNow);
  const clock = matchClock(match, now - receivedAt(match.asOf));
  if (clock === null) return null;
  const seconds = holdSeconds(`${match.matchId}|${match.startsAt}`, clock.phase, clock.seconds);
  const text =
    clock.phase === 'HT'
      ? t('halfTime')
      : clock.phase === 'FT'
        ? t('fullTime')
        : `${t(clock.phase === '1H' ? 'period1' : 'period2')} | ${formatClock(seconds)}`;
  return (
    <span className="whitespace-nowrap text-xs font-semibold tabular-nums text-foreground-alt">
      {text}
    </span>
  );
}
