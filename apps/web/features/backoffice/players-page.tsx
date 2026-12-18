'use client';

import {
  PLAYER_SORTS,
  RISK_LEVELS,
  type PlayerRiskSummary,
  type PlayerSort,
  type RiskLevel,
} from 'contracts';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState, type ReactElement, type ReactNode } from 'react';
import {
  Badge,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TablePanel,
  TableRow,
} from 'ui';
import { BACKOFFICE_PATH } from '../../lib/constants';
import { useFormatters } from './format';
import { LevelBadge } from './level-badge';
import { LoadMore, Loading, QueryError } from './query-state';
import { SelectField } from './select-field';
import { flatten, usePlayers } from './use-backoffice';

const SORT_LABEL = {
  score: 'sortScore',
  requests: 'sortRequests',
  exposure: 'sortExposure',
  lastActivity: 'sortLastActivity',
} as const satisfies Record<PlayerSort, string>;

export function SignalChips({ signals }: { signals: readonly string[] }): ReactElement {
  const t = useTranslations();
  if (signals.length === 0) {
    return <span className="text-muted-foreground">{t('backoffice.players.noSignals')}</span>;
  }
  return (
    <ul className="flex flex-wrap gap-1">
      {signals.map((code) => (
        <li key={code}>
          <Badge>{t(`signal.${code as 'STAKE_SPIKE'}`)}</Badge>
        </li>
      ))}
    </ul>
  );
}

function PlayerRow({ player }: { player: PlayerRiskSummary }): ReactElement {
  const t = useTranslations();
  const { money } = useFormatters();
  return (
    <TableRow>
      <TableCell label={t('common.player')}>
        <Link
          className="font-semibold underline-offset-2 hover:underline"
          href={`${BACKOFFICE_PATH}/players/${encodeURIComponent(player.playerId)}`}
        >
          {player.displayName}
        </Link>
      </TableCell>
      <TableCell label={t('common.status')}>
        {player.isRisky ? t('backoffice.players.riskYes') : t('backoffice.players.riskNo')}
      </TableCell>
      <TableCell label={t('backoffice.players.level')}>
        <LevelBadge level={player.level} />
      </TableCell>
      <TableCell label={t('common.score')}>{player.score}</TableCell>
      <TableCell label={t('backoffice.players.topSignals')}>
        <SignalChips signals={player.topSignals} />
      </TableCell>
      <TableCell label={t('backoffice.players.requests')}>{player.requestsAnalysed}</TableCell>
      <TableCell label={t('common.balance')}>
        {money(player.balance.available, player.balance.currency)}
      </TableCell>
      <TableCell label={t('common.exposure')}>
        {money(player.openExposure, player.balance.currency)}
      </TableCell>
    </TableRow>
  );
}

function Labelled({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <label className="space-y-1">
      <span className="block text-sm font-semibold">{label}</span>
      {children}
    </label>
  );
}

interface Draft {
  level: RiskLevel | '';
  isRisky: boolean;
  search: string;
  sort: PlayerSort;
}

function PlayerFiltersBar({
  draft,
  onChange,
}: {
  draft: Draft;
  onChange: (patch: Partial<Draft>) => void;
}): ReactElement {
  const t = useTranslations();
  return (
    <div className="flex flex-wrap items-end gap-3">
      <SelectField
        label={t('common.level')}
        value={draft.level}
        options={[
          { value: '', label: t('backoffice.players.allLevels') },
          ...RISK_LEVELS.map((value) => ({ value, label: t(`riskLevel.${value}`) })),
        ]}
        onChange={(level) => {
          onChange({ level });
        }}
      />
      <SelectField
        label={t('backoffice.players.sort')}
        value={draft.sort}
        options={PLAYER_SORTS.map((value) => ({
          value,
          label: t(`backoffice.players.${SORT_LABEL[value]}`),
        }))}
        onChange={(sort) => {
          onChange({ sort });
        }}
      />
      <Labelled label={t('backoffice.players.searchLabel')}>
        <Input
          type="search"
          value={draft.search}
          maxLength={64}
          onChange={(event) => {
            onChange({ search: event.target.value });
          }}
        />
      </Labelled>
      <label className="flex items-center gap-2 pb-3 text-sm font-semibold">
        <input
          type="checkbox"
          checked={draft.isRisky}
          onChange={(event) => {
            onChange({ isRisky: event.target.checked });
          }}
        />
        {t('backoffice.players.onlyRisky')}
      </label>
    </div>
  );
}

function PlayersTable({ players }: { players: PlayerRiskSummary[] }): ReactElement {
  const t = useTranslations();
  return (
    <TablePanel>
      <Table stacked aria-label={t('backoffice.players.title')}>
        <TableHeader>
          <TableRow>
            <TableHead>{t('common.player')}</TableHead>
            <TableHead>{t('common.status')}</TableHead>
            <TableHead>{t('backoffice.players.level')}</TableHead>
            <TableHead>{t('common.score')}</TableHead>
            <TableHead>{t('backoffice.players.topSignals')}</TableHead>
            <TableHead>{t('backoffice.players.requests')}</TableHead>
            <TableHead>{t('common.balance')}</TableHead>
            <TableHead>{t('common.exposure')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {players.map((player) => (
            <PlayerRow key={player.playerId} player={player} />
          ))}
        </TableBody>
      </Table>
    </TablePanel>
  );
}

/** Players with their risk verdict (spec 004): filters go to the API, pages load on demand. */
export function PlayersPage(): ReactElement {
  const t = useTranslations();
  const [draft, setDraft] = useState<Draft>({
    level: '',
    isRisky: false,
    search: '',
    sort: 'score',
  });
  const query = usePlayers({
    level: draft.level || undefined,
    isRisky: draft.isRisky || undefined,
    search: draft.search || undefined,
    sort: draft.sort,
  });
  const players = flatten(query.data);

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-extrabold">{t('backoffice.players.title')}</h1>
      <PlayerFiltersBar
        draft={draft}
        onChange={(patch) => {
          setDraft((current) => ({ ...current, ...patch }));
        }}
      />
      {query.isError ? (
        <QueryError
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : query.isPending ? (
        <Loading />
      ) : (
        <>
          <PlayersTable players={players} />
          {players.length === 0 ? <p>{t('common.empty')}</p> : null}
          <LoadMore
            hasNextPage={query.hasNextPage}
            isFetching={query.isFetchingNextPage}
            label={t('backoffice.players.loadMore')}
            onClick={() => {
              void query.fetchNextPage();
            }}
          />
        </>
      )}
    </section>
  );
}
