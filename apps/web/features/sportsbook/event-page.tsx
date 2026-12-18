'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import type { DemoMatch } from 'contracts';
import { LiveDot, Spinner } from 'ui';
import { BallIcon } from '../../components/ball-icon';
import { CountryFlag } from '../../components/country-flag';
import { ApiFailure } from '../betting/betting-api';
import { useMatchById } from '../betting/use-betting';
import { Breadcrumb, SportTabs } from './chrome';
import { EventFeed } from './event-feed';
import { MarketCard } from './market-card';
import { MatchClock } from './match-clock';
import { formatKickoff } from './model';

function Crest({ name }: { name: string }): ReactElement {
  return (
    <span
      aria-hidden={true}
      className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary-hover text-sm font-extrabold"
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

function TeamsBar({ match }: { match: DemoMatch }): ReactElement {
  const t = useTranslations('sportsbook');
  return (
    <header className="rounded-xl bg-card">
      <div className="flex flex-col items-center gap-1 px-3 pt-2 text-xs font-bold uppercase text-foreground-alt">
        <span className="flex items-center gap-1.5">
          <BallIcon className="size-3.5" />
          <CountryFlag code={match.countryCode} />
          {match.competition ?? t('football')}
        </span>
        <span className="flex items-center gap-2">
          <time dateTime={match.startsAt} className="rounded bg-secondary px-2 py-0.5">
            {formatKickoff(match.startsAt)}
          </time>
          {match.isLive ? (
            <span className="flex items-center gap-1.5 text-success">
              <LiveDot label={t('liveBadge')} />
              {t('liveBadge')}
            </span>
          ) : null}
          <MatchClock match={match} />
        </span>
      </div>
      <div className="flex items-center justify-between gap-3 p-3 text-base font-bold">
        <span className="flex min-w-0 items-center gap-2">
          <Crest name={match.homeTeam} />
          <span className="truncate">{match.homeTeam}</span>
        </span>
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate">{match.awayTeam}</span>
          <Crest name={match.awayTeam} />
        </span>
      </div>
    </header>
  );
}

/** Event page: teams bar and one collapsible card per market, generic over whatever the catalogue serves. */
export function EventPage({ matchId }: { matchId: string }): ReactElement {
  const t = useTranslations();
  const query = useMatchById(matchId);
  const match = query.data;

  if (query.isError) {
    const gone =
      query.error instanceof ApiFailure &&
      (query.error.status === 404 || query.error.status === 400);
    return (
      <div className="space-y-3">
        <p role="alert" className="rounded-xl bg-card p-4">
          {gone ? t('sportsbook.matchNotFound') : t('player.loadError')}
        </p>
        <Link href="/" className="inline-block text-brand-300 underline">
          {t('sportsbook.backToList')}
        </Link>
      </div>
    );
  }
  if (!match) {
    return (
      <div className="grid place-items-center py-20">
        <Spinner label={t('common.loading')} />
      </div>
    );
  }
  const name = t('sportsbook.vs', { home: match.homeTeam, away: match.awayTeam });
  return (
    <div className="space-y-3">
      <SportTabs />
      <Breadcrumb
        items={[
          { label: t('sportsbook.home'), href: '/' },
          { label: t('sportsbook.football'), href: '/' },
          ...(match.competition === undefined ? [] : [{ label: match.competition }]),
          { label: name },
        ]}
      />
      <h1 className="sr-only">{name}</h1>
      <TeamsBar match={match} />
      <EventFeed match={match} />
      {match.phase === 'FT' ? (
        <p role="status" className="rounded-xl bg-card p-4 text-muted-foreground">
          {t('sportsbook.matchFinished')}
        </p>
      ) : null}
      {match.isLive && match.markets.length === 0 ? (
        <p role="status" className="rounded-xl bg-card p-4 text-muted-foreground">
          {t('sportsbook.marketsUnavailable')}
        </p>
      ) : null}
      <div className="space-y-3">
        {match.markets.map((market) => (
          <MarketCard key={market.market} match={match} market={market} />
        ))}
      </div>
    </div>
  );
}
