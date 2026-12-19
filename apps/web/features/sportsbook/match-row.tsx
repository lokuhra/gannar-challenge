'use client';

import { ChartColumn, ChevronDown, ChevronsRight, ClipboardList, Star, Table2 } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import type { DemoMatch } from 'contracts';
import { cn } from 'ui';
import { CountryFlag } from '../../components/country-flag';
import { useSessionPlayer } from '../betting/use-betting';
import { useFavoritesStore, matchKey } from './favorites-store';
import { useLabels } from './labels';
import { ROW_COLUMNS } from './market-columns';
import { MatchClock } from './match-clock';
import { formatKickoff, marketOf } from './model';
import { useOddsFlash } from './use-odds-flash';
import { OddsButton } from './odds-button';

export function StarButton({ itemKey, name }: { itemKey: string; name: string }): ReactElement {
  const t = useTranslations('sportsbook');
  const active = useFavoritesStore((state) => state.starred.has(itemKey));
  const toggle = useFavoritesStore((state) => state.toggle);
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={t('favorite', { name })}
      className="grid size-7 shrink-0 place-items-center rounded-md text-foreground outline-none hover:bg-secondary focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
      onClick={() => {
        toggle(itemKey);
      }}
    >
      <Star aria-hidden={true} className={cn('size-4', active && 'fill-current text-brand-300')} />
    </button>
  );
}

/** Scoreboard, lineup and stats of the reference live rows; decorative until those pages exist. */
function StatIcons(): ReactElement {
  return (
    <span
      data-testid="stat-icons"
      aria-hidden="true"
      className="ml-auto flex items-center gap-2 text-muted-foreground"
    >
      <Table2 className="size-4" />
      <ClipboardList className="size-4" />
      <ChartColumn className="size-4" />
    </span>
  );
}

/**
 * A visitor without a session sees the same live score as everyone, not the timeline of their own bets (T47b),
 * so it is labelled as a preview; a signed-in player's score is theirs.
 */
function PreviewTag(): ReactElement | null {
  const t = useTranslations('sportsbook');
  const session = useSessionPlayer();
  if (session.data !== null) return null;
  return (
    <span
      title={t('scorePreviewHint')}
      className="rounded bg-secondary px-1.5 py-0.5 text-[11px] font-bold uppercase leading-none text-foreground-alt"
    >
      {t('scorePreview')}
    </span>
  );
}

function When({ match }: { match: DemoMatch }): ReactElement {
  const t = useTranslations('sportsbook');
  if (!match.isLive && match.phase !== 'FT') {
    return (
      <time dateTime={match.startsAt} className="text-xs font-semibold text-foreground-alt">
        {formatKickoff(match.startsAt)}
      </time>
    );
  }
  return (
    // Wraps in the narrow left column (desktop with the slip open), instead of running under the stat icons
    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
      <span className="rounded bg-destructive px-1.5 py-0.5 text-[11px] font-bold uppercase leading-none text-foreground">
        {t('liveBadge')}
      </span>
      <MatchClock match={match} />
      <PreviewTag />
    </span>
  );
}

/** A score that flashes for a moment when it changes: a goal (T67). */
function Score({ value }: { value: number }): ReactElement {
  const flash = useOddsFlash(String(value));
  return (
    <p data-flash={flash ?? undefined} className="ui-odds rounded px-1">
      {value}
    </p>
  );
}

function Teams({ match }: { match: DemoMatch }): ReactElement {
  const t = useTranslations('sportsbook');
  const live = match.live;
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1 space-y-0.5 text-sm font-semibold">
        <p className="truncate">{match.homeTeam}</p>
        <p className="truncate">{match.awayTeam}</p>
      </div>
      {live === undefined ? null : (
        <div
          role="img"
          aria-label={t('score', {
            home: match.homeTeam,
            homeScore: live.homeScore,
            away: match.awayTeam,
            awayScore: live.awayScore,
          })}
          className="space-y-0.5 text-right text-sm font-bold tabular-nums"
        >
          <Score value={live.homeScore} />
          <Score value={live.awayScore} />
        </div>
      )}
    </div>
  );
}

function OddsColumn({ match, id }: { match: DemoMatch; id: string }): ReactElement {
  const t = useTranslations('sportsbook');
  const labels = useLabels();
  const market = marketOf(match, id);
  if (market === undefined) {
    return (
      <div className="grid h-12 place-items-center rounded-md bg-secondary/40 text-muted-foreground">
        <span aria-hidden={true}>{t('dash')}</span>
        <span className="sr-only">{t('notOffered')}</span>
      </div>
    );
  }
  return (
    <div className="space-y-1">
      {/* On a phone the two columns stack and the dropdowns are far above: name the market here */}
      <p
        aria-hidden={true}
        className="flex items-center gap-1 text-xs font-bold text-muted-foreground md:hidden"
      >
        <span className="truncate">{labels.short(market)}</span>
        <ChevronsRight className="size-3.5 shrink-0" />
      </p>
      <div
        role="group"
        aria-label={labels.title(market)}
        className={cn(
          'grid gap-1.5',
          market.selections.length === 2 ? 'grid-cols-2' : 'grid-cols-3',
        )}
      >
        {market.selections.map((selection) => (
          <OddsButton
            key={selection.selectionId}
            match={match}
            market={market}
            selection={selection}
            variant="card"
          />
        ))}
      </div>
    </div>
  );
}

/** The two market columns of a row; a live match whose markets are gone says so instead of showing dashes (T55). */
function OddsColumns({
  match,
  columns,
}: {
  match: DemoMatch;
  columns: readonly [string, string];
}): ReactElement {
  const t = useTranslations('sportsbook');
  if (match.phase === 'FT') {
    return (
      <p
        role="status"
        className="col-span-2 grid h-12 place-items-center rounded-md bg-secondary/40 px-2 text-center text-sm text-muted-foreground md:col-start-2 md:row-start-1"
      >
        {t('matchFinished')}
      </p>
    );
  }
  if (match.isLive && match.markets.length === 0) {
    return (
      <p
        role="status"
        className="col-span-2 grid h-12 place-items-center rounded-md bg-secondary/40 px-2 text-center text-sm text-muted-foreground md:col-start-2 md:row-start-1"
      >
        {t('marketsUnavailable')}
      </p>
    );
  }
  return (
    <>
      <div className="col-span-2 md:col-span-1 md:col-start-2 md:row-start-1">
        <OddsColumn match={match} id={columns[0]} />
      </div>
      <div className="col-span-2 md:col-span-1 md:col-start-3 md:row-start-1">
        <OddsColumn match={match} id={columns[1]} />
      </div>
    </>
  );
}

/** One match as a GANNAR list row: when, league, teams with the live score, two odds columns, chevron. */
export function MatchRow({
  match,
  columns,
}: {
  match: DemoMatch;
  columns: readonly [string, string];
}): ReactElement {
  const t = useTranslations('sportsbook');
  const labels = useLabels();
  const name = t('vs', { home: match.homeTeam, away: match.awayTeam });
  return (
    <article
      aria-label={name}
      className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-xl bg-card px-3 py-3 ${ROW_COLUMNS}`}
    >
      <div className="min-w-0 space-y-2 md:col-start-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <StarButton itemKey={matchKey(match.matchId)} name={name} />
          <When match={match} />
          {match.isLive ? <StatIcons /> : null}
          {match.competition === undefined ? null : (
            <span
              className={cn(
                'flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground',
                !match.isLive && 'ml-auto',
              )}
            >
              <CountryFlag code={match.countryCode} />
              <span>{labels.league(match.competition, match.countryCode)}</span>
            </span>
          )}
        </div>
        <Teams match={match} />
      </div>
      <OddsColumns match={match} columns={columns} />
      <Link
        href={`/match/${encodeURIComponent(match.matchId)}`}
        aria-label={t('expandMarkets', { home: match.homeTeam, away: match.awayTeam })}
        className="col-start-2 row-start-1 grid h-10 w-10 place-items-center rounded-md bg-secondary text-foreground outline-none hover:bg-secondary-hover focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring md:col-start-4"
      >
        <ChevronDown aria-hidden={true} className="size-5" />
      </Link>
    </article>
  );
}
