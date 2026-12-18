'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import type { DemoMatch } from 'contracts';

/** What already happened in a live match, newest first: goals, cards and corners with their minute (T67). */
export function EventFeed({ match }: { match: DemoMatch }): ReactElement | null {
  const t = useTranslations('sportsbook');
  const live = match.live;
  if (live === undefined) return null;
  const events = [...(live.events ?? [])].reverse();
  return (
    <section className="rounded-xl bg-card p-3">
      <h2 className="mb-2 text-sm font-bold">{t('eventFeed')}</h2>
      {events.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('noEvents')}</p>
      ) : (
        <ul aria-label={t('eventFeed')} className="space-y-1 text-sm">
          {events.map((event) => (
            <li key={`${String(event.minute)}-${event.type}-${event.team}`} className="flex gap-2">
              <span className="w-8 shrink-0 font-bold tabular-nums">{`${String(event.minute)}'`}</span>
              <span>{t(`events.${event.type}`)}</span>
              <span className="text-muted-foreground">
                {event.team === 'home' ? match.homeTeam : match.awayTeam}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
