'use client';

import { Minus, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useDeferredValue, useId, useState, type ReactElement } from 'react';
import type { DemoMatch } from 'contracts';
import { cn } from 'ui';
import { CountryFlag } from '../../components/country-flag';
import { PageLoader } from '../../components/page-loader';
import { ApiFailure } from '../betting/betting-api';
import { useMatches } from '../betting/use-betting';
import { Breadcrumb } from './chrome';
import { leagueKey, matchKey, useFavoritesStore } from './favorites-store';
import { FeaturedCarousel } from './featured-carousel';
import { useLabels } from './labels';
import { MarketColumns } from './market-columns';
import { MatchRow, StarButton } from './match-row';
import {
  SECTIONS,
  columnOptions,
  defaultColumns,
  formatDay,
  groupByLeague,
  groupByTime,
  sectionCounts,
  defaultSection,
  sectionOf,
  sortFavorites,
  type Section,
} from './model';

export type Scope = 'all' | 'live' | 'upcoming';
type Grouping = 'league' | 'time';

const VISIBLE: Record<Scope, readonly Section[]> = {
  all: SECTIONS,
  live: ['live'],
  upcoming: ['today', 'tomorrow', 'upcoming'],
};

const TAB =
  'inline-flex h-9 items-center gap-1.5 border-b-2 px-2 text-sm font-bold outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring';

function Group({
  title,
  head,
  children,
}: {
  title: string;
  head?: ReactElement;
  children: ReactElement;
}): ReactElement {
  const t = useTranslations('sportsbook');
  const [open, setOpen] = useState(true);
  const id = useId();
  return (
    <section aria-labelledby={`${id}-title`} className="space-y-2">
      <div className="flex h-11 rounded-xl bg-card items-center gap-2 px-3">
        {head}
        <h2 id={`${id}-title`} className="flex-1 truncate text-sm font-bold">
          {title}
        </h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-body`}
          aria-label={t('leagueToggle', { league: title })}
          className="grid size-7 place-items-center rounded-md text-foreground-alt outline-none hover:bg-secondary hover:text-foreground focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
          onClick={() => {
            setOpen((value) => !value);
          }}
        >
          {open ? (
            <Minus aria-hidden={true} className="size-4" />
          ) : (
            <Plus aria-hidden={true} className="size-4" />
          )}
        </button>
      </div>
      <div id={`${id}-body`} hidden={!open} className="space-y-2">
        {children}
      </div>
    </section>
  );
}

function Rows({
  matches,
  columns,
}: {
  matches: DemoMatch[];
  columns: readonly [string, string];
}): ReactElement {
  return (
    <>
      {matches.map((match) => (
        <MatchRow key={match.matchId} match={match} columns={columns} />
      ))}
    </>
  );
}

function Matches({
  matches,
  grouping,
  columns,
}: {
  matches: DemoMatch[];
  grouping: Grouping;
  columns: readonly [string, string];
}): ReactElement {
  const t = useTranslations('sportsbook');
  const labels = useLabels();
  const locale = useLocale();
  const starred = useFavoritesStore((state) => state.starred);
  if (matches.length === 0) {
    return <p className="rounded-xl bg-card p-4 text-muted-foreground">{t('noMatches')}</p>;
  }
  if (grouping === 'league') {
    const groups = sortFavorites(groupByLeague(matches), starred, (g) => leagueKey(g.league));
    return (
      <div className="space-y-3">
        {groups.map((group) => {
          const title = group.league
            ? labels.league(group.league, group.matches[0]?.countryCode)
            : t('otherLeague');
          return (
            <Group
              key={group.league}
              title={title}
              head={
                <>
                  <StarButton itemKey={leagueKey(group.league)} name={title} />
                  <CountryFlag code={group.matches[0]?.countryCode} />
                </>
              }
            >
              <Rows
                matches={sortFavorites(group.matches, starred, (m) => matchKey(m.matchId))}
                columns={columns}
              />
            </Group>
          );
        })}
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {groupByTime(matches).map((group) => (
        <Group key={group.day} title={formatDay(group.day, locale)}>
          <Rows matches={group.matches} columns={columns} />
        </Group>
      ))}
    </div>
  );
}

function TabRow<T extends string>({
  label,
  panelId,
  values,
  active,
  text,
  onPick,
}: {
  label: string;
  panelId: string;
  values: readonly T[];
  active: T;
  text: (value: T) => ReactElement | string;
  onPick: (value: T) => void;
}): ReactElement {
  return (
    <div
      role="tablist"
      aria-label={label}
      className="flex flex-wrap gap-3 rounded-xl bg-card px-3 pt-2"
    >
      {values.map((value) => (
        <button
          key={value}
          type="button"
          role="tab"
          aria-selected={value === active}
          aria-controls={panelId}
          className={cn(
            TAB,
            value === active
              ? 'border-primary text-brand-300 hover:text-foreground'
              : 'border-transparent text-foreground-alt hover:text-foreground',
          )}
          onClick={() => {
            onPick(value);
          }}
        >
          {text(value)}
        </button>
      ))}
    </div>
  );
}

function ListBody({ scope, matches }: { scope: Scope; matches: DemoMatch[] }): ReactElement {
  const t = useTranslations('sportsbook');
  const [now] = useState(() => new Date());
  const [chosen, setChosen] = useState<Section | null>(null);
  const [grouping, setGrouping] = useState<Grouping>('league');
  const options = columnOptions(matches);
  const [picked, setPicked] = useState<[string, string] | null>(null);
  const columns = picked ?? defaultColumns(options);
  const panelId = useId();
  const visible = VISIBLE[scope];
  const counts = sectionCounts(matches, now);
  const active =
    chosen !== null && visible.includes(chosen) ? chosen : defaultSection(visible, counts);
  return (
    <>
      <FeaturedCarousel matches={matches} />
      <TabRow<Section>
        label={t('sections')}
        panelId={panelId}
        values={visible}
        active={active}
        text={(section) => (
          <>
            {t(section)}
            <span>{counts[section]}</span>
          </>
        )}
        onPick={setChosen}
      />
      <TabRow<Grouping>
        label={t('groupBy')}
        panelId={panelId}
        values={['league', 'time'] as const}
        active={grouping}
        text={(value) => t(value === 'league' ? 'byLeague' : 'byTime')}
        onPick={setGrouping}
      />
      <MarketColumns
        options={options}
        columns={columns}
        onChange={(index, market) => {
          setPicked(index === 0 ? [market, columns[1]] : [columns[0], market]);
        }}
      />
      <div id={panelId} role="tabpanel" className="space-y-3">
        <Matches
          columns={columns}
          matches={matches.filter((match) => sectionOf(match, now) === active)}
          grouping={grouping}
        />
      </div>
    </>
  );
}

/** Football list: sport tabs, breadcrumb, Live / Today / Tomorrow / Upcoming with counts, by league or by time. */
export function MatchListPage({ scope }: { scope: Scope }): ReactElement {
  const t = useTranslations();
  const matches = useMatches();
  // A query result is a synchronous update; deferred, React renders the long list in slices and the
  // main thread stays responsive (T179)
  const list = useDeferredValue(matches.data);
  let body: ReactElement;
  if (matches.isError) {
    const code = matches.error instanceof ApiFailure ? matches.error.code : null;
    body = (
      <p role="alert" className="rounded-xl bg-card p-4">
        {code === null ? t('player.loadError') : t(`error.${code}` as 'error.INTERNAL')}
      </p>
    );
  } else if (!list) {
    body = <PageLoader first={matches.errorUpdateCount === 0} />;
  } else {
    body = <ListBody scope={scope} matches={list} />;
  }
  return (
    <div className="space-y-3">
      <Breadcrumb
        items={[{ label: t('sportsbook.home'), href: '/' }, { label: t('sportsbook.football') }]}
      />
      <h1 className="sr-only">{t('sportsbook.football')}</h1>
      {body}
    </div>
  );
}
