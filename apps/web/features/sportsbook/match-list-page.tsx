'use client';

import { Minus, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState, type ReactElement } from 'react';
import type { DemoMatch } from 'contracts';
import { Spinner, cn } from 'ui';
import { CountryFlag } from '../../components/country-flag';
import { ApiFailure } from '../betting/betting-api';
import { useMatches } from '../betting/use-betting';
import { Breadcrumb, SportTabs } from './chrome';
import { MatchCard } from './match-card';
import {
  SECTIONS,
  formatDay,
  groupByLeague,
  groupByTime,
  sectionCounts,
  sectionOf,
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
  flag,
  code,
  children,
}: {
  title: string;
  flag: boolean;
  code?: string | undefined;
  children: ReactElement;
}): ReactElement {
  const t = useTranslations('sportsbook');
  const [open, setOpen] = useState(true);
  const id = useId();
  return (
    <section aria-labelledby={`${id}-title`} className="rounded-xl bg-card">
      <div className="flex h-11 items-center gap-2 px-3">
        {flag ? <CountryFlag code={code} /> : null}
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
      <div id={`${id}-body`} hidden={!open} className="p-3 pt-0">
        {children}
      </div>
    </section>
  );
}

function CardGrid({ matches }: { matches: DemoMatch[] }): ReactElement {
  return (
    <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(240px,1fr))]">
      {matches.map((match) => (
        <MatchCard key={match.matchId} match={match} />
      ))}
    </div>
  );
}

function Matches({
  matches,
  grouping,
}: {
  matches: DemoMatch[];
  grouping: Grouping;
}): ReactElement {
  const t = useTranslations('sportsbook');
  const locale = useLocale();
  if (matches.length === 0) {
    return <p className="rounded-xl bg-card p-4 text-muted-foreground">{t('noMatches')}</p>;
  }
  if (grouping === 'league') {
    return (
      <div className="space-y-3">
        {groupByLeague(matches).map((group) => (
          <Group
            key={group.league}
            title={group.league || t('otherLeague')}
            flag={true}
            code={group.matches[0]?.countryCode}
          >
            <CardGrid matches={group.matches} />
          </Group>
        ))}
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {groupByTime(matches).map((group) => (
        <Group key={group.day} title={formatDay(group.day, locale)} flag={false}>
          <CardGrid matches={group.matches} />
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
              ? 'border-primary text-brand-300'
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
  const panelId = useId();
  const visible = VISIBLE[scope];
  const counts = sectionCounts(matches, now);
  const active =
    chosen !== null && visible.includes(chosen)
      ? chosen
      : (visible.find((section) => counts[section] > 0) ?? visible[0] ?? 'live');
  return (
    <>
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
      <div id={panelId} role="tabpanel">
        <Matches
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
  let body: ReactElement;
  if (matches.isError) {
    const code = matches.error instanceof ApiFailure ? matches.error.code : null;
    body = (
      <p role="alert" className="rounded-xl bg-card p-4">
        {code === null ? t('player.loadError') : t(`error.${code}` as 'error.INTERNAL')}
      </p>
    );
  } else if (!matches.data) {
    body = (
      <div className="grid place-items-center py-20">
        <Spinner label={t('common.loading')} />
      </div>
    );
  } else {
    body = <ListBody scope={scope} matches={matches.data} />;
  }
  return (
    <div className="space-y-3">
      <SportTabs />
      <Breadcrumb
        items={[{ label: t('sportsbook.home'), href: '/' }, { label: t('sportsbook.football') }]}
      />
      <h1 className="sr-only">{t('sportsbook.football')}</h1>
      {body}
    </div>
  );
}
