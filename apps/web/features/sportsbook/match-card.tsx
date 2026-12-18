'use client';

import { ChevronLeft, ChevronRight, ChevronsRight } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState, type ReactElement } from 'react';
import type { DemoMatch } from 'contracts';
import { LiveDot } from 'ui';
import { BallIcon } from '../../components/ball-icon';
import { CountryFlag } from '../../components/country-flag';
import { useLabels } from './labels';
import { cardMarkets, cycleIndex, formatKickoff } from './model';
import { OddsButton } from './odds-button';

const ARROW =
  'grid size-7 place-items-center rounded-md text-foreground-alt outline-none hover:bg-secondary hover:text-foreground focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring';

function CardHeader({ match }: { match: DemoMatch }): ReactElement {
  const t = useTranslations('sportsbook');
  return (
    <Link
      href={`/match/${encodeURIComponent(match.matchId)}`}
      className="flex flex-col gap-1 rounded-md outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
    >
      <span className="flex items-center gap-2 text-sm font-bold">
        <BallIcon className="size-4 shrink-0" />
        <time dateTime={match.startsAt} className="whitespace-nowrap">
          {formatKickoff(match.startsAt)}
        </time>
        {match.isLive ? <LiveDot label={t('liveBadge')} className="ml-auto" /> : null}
      </span>
      {match.competition === undefined ? null : (
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <CountryFlag code={match.countryCode} />
          <span className="truncate">{match.competition}</span>
        </span>
      )}
      <span className="truncate text-sm font-semibold">{match.homeTeam}</span>
      <span className="truncate text-sm font-semibold">{match.awayTeam}</span>
    </Link>
  );
}

function Arrows({
  count,
  index,
  onChange,
}: {
  count: number;
  index: number;
  onChange: (next: number) => void;
}): ReactElement {
  const t = useTranslations('sportsbook');
  return (
    <span className="flex shrink-0 items-center">
      <button
        type="button"
        aria-label={t('previousMarket')}
        className={ARROW}
        onClick={() => {
          onChange(cycleIndex(index, -1, count));
        }}
      >
        <ChevronLeft aria-hidden={true} className="size-4" />
      </button>
      <button
        type="button"
        aria-label={t('nextMarket')}
        className={ARROW}
        onClick={() => {
          onChange(cycleIndex(index, 1, count));
        }}
      >
        <ChevronRight aria-hidden={true} className="size-4" />
      </button>
    </span>
  );
}

/** The GANNAR match card: kickoff, league, two team rows, the market with cycling arrows, three odds. */
export function MatchCard({ match }: { match: DemoMatch }): ReactElement {
  const t = useTranslations('sportsbook');
  const labels = useLabels();
  const markets = cardMarkets(match);
  const [index, setIndex] = useState(0);
  const market = markets[index];
  const name = t('vs', { home: match.homeTeam, away: match.awayTeam });
  return (
    <div
      role="group"
      aria-label={name}
      className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-card p-3"
    >
      <CardHeader match={match} />
      {market === undefined ? null : (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1 text-xs font-bold text-muted-foreground">
              <span className="truncate">{labels.short(market)}</span>
              <ChevronsRight aria-hidden={true} className="size-3.5 shrink-0" />
            </span>
            {markets.length > 1 ? (
              <Arrows count={markets.length} index={index} onChange={setIndex} />
            ) : null}
          </div>
          <div
            className={
              market.selections.length === 2
                ? 'grid grid-cols-2 gap-1.5'
                : 'grid grid-cols-3 gap-1.5'
            }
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
        </>
      )}
    </div>
  );
}
