'use client';

import { MONEY_PATTERN, type PlayerRiskDetail } from 'contracts';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { ReactElement, ReactNode } from 'react';
import {
  Card,
  CardBody,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TablePanel,
  TableRow,
} from 'ui';
import { BACKOFFICE_PATH } from '../../lib/constants';
import { DecisionsTable } from './decisions-table';
import { useFormatters } from './format';
import { LevelBadge } from './level-badge';
import { LevelOverrideDialog } from './level-override-dialog';
import { Loading, QueryError } from './query-state';
import { useCanEdit, usePlayer } from './use-backoffice';

function Fact({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-lg font-semibold">{children}</dd>
    </div>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-bold">{title}</h2>
      {children}
    </section>
  );
}

function Summary({ player }: { player: PlayerRiskDetail }): ReactElement {
  const t = useTranslations();
  const { money } = useFormatters();
  const { currency } = player.balance;
  return (
    <Card>
      <CardBody>
        <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Fact label={t('common.score')}>{player.score}</Fact>
          <Fact label={t('backoffice.players.requests')}>{player.requestsAnalysed}</Fact>
          <Fact label={t('backoffice.players.accepted')}>{player.acceptedCount}</Fact>
          <Fact label={t('backoffice.players.rejected')}>{player.rejectedCount}</Fact>
          <Fact label={t('common.balance')}>{money(player.balance.available, currency)}</Fact>
          <Fact label={t('backoffice.players.exposure')}>
            {money(player.openExposure, currency)}
          </Fact>
        </dl>
      </CardBody>
    </Card>
  );
}

function SignalsTable({ player }: { player: PlayerRiskDetail }): ReactElement {
  const t = useTranslations();
  return (
    <TablePanel>
      <Table aria-label={t('backoffice.players.signalBreakdown')}>
        <TableHeader>
          <TableRow>
            <TableHead>{t('backoffice.rules.signalName')}</TableHead>
            <TableHead>{t('backoffice.players.value')}</TableHead>
            <TableHead>{t('backoffice.players.threshold')}</TableHead>
            <TableHead>{t('backoffice.decisions.score')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {player.signals.length === 0 ? (
            <TableRow>
              <TableCell colSpan={4}>{t('backoffice.players.noSignals')}</TableCell>
            </TableRow>
          ) : null}
          {player.signals.map((signal) => (
            <TableRow key={signal.code}>
              <TableCell>{t(`signal.${signal.code}`)}</TableCell>
              <TableCell>{signal.value}</TableCell>
              <TableCell>{signal.threshold}</TableCell>
              <TableCell>
                {t('backoffice.players.signalPoints', { points: signal.points })}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TablePanel>
  );
}

function LimitsTable({ player }: { player: PlayerRiskDetail }): ReactElement {
  const t = useTranslations();
  const { money } = useFormatters();
  return (
    <TablePanel>
      <Table aria-label={t('backoffice.players.effectiveLimits')}>
        <TableBody>
          {Object.entries(player.effectiveLimits).map(([code, value]) => (
            <TableRow key={code}>
              <TableCell>{t.has(`reason.${code}`) ? t(`reason.${code}`) : code}</TableCell>
              <TableCell>
                {MONEY_PATTERN.test(value) ? money(value, player.balance.currency) : value}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TablePanel>
  );
}

function LevelHistoryTable({ player }: { player: PlayerRiskDetail }): ReactElement {
  const t = useTranslations();
  const { dateTime } = useFormatters();
  return (
    <TablePanel>
      <Table aria-label={t('backoffice.players.levelHistory')}>
        <TableHeader>
          <TableRow>
            <TableHead>{t('common.time')}</TableHead>
            <TableHead>{t('common.level')}</TableHead>
            <TableHead>{t('common.score')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {player.levelHistory.length === 0 ? (
            <TableRow>
              <TableCell colSpan={3}>{t('common.empty')}</TableCell>
            </TableRow>
          ) : null}
          {player.levelHistory.map((entry) => (
            <TableRow key={entry.changedAt}>
              <TableCell>{dateTime(entry.changedAt)}</TableCell>
              <TableCell>
                <LevelBadge level={entry.level} />
              </TableCell>
              <TableCell>{entry.score}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TablePanel>
  );
}

function Detail({ player }: { player: PlayerRiskDetail }): ReactElement {
  const t = useTranslations();
  const canEdit = useCanEdit();
  return (
    <div className="space-y-6">
      <Link
        href={`${BACKOFFICE_PATH}/players`}
        className="text-sm underline-offset-2 hover:underline"
      >
        {t('backoffice.players.backToList')}
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-extrabold">{player.displayName}</h1>
        <LevelBadge level={player.level} />
        {player.isLevelOverridden ? <span>{t('backoffice.players.overridden')}</span> : null}
        {canEdit ? <LevelOverrideDialog player={player} /> : null}
      </div>
      <Summary player={player} />
      <Block title={t('backoffice.players.signalBreakdown')}>
        <SignalsTable player={player} />
      </Block>
      <Block title={t('backoffice.players.effectiveLimits')}>
        <LimitsTable player={player} />
      </Block>
      <Block title={t('backoffice.players.levelHistory')}>
        <LevelHistoryTable player={player} />
      </Block>
      <Block title={t('backoffice.players.topups')}>
        <TopupsTable player={player} />
      </Block>
      <Block title={t('backoffice.players.recentDecisions')}>
        <DecisionsTable
          label={t('backoffice.players.recentDecisions')}
          decisions={player.recentDecisions}
        />
      </Block>
    </div>
  );
}

/** Demo top-ups of the player, each its own ledger entry (T55b). */
function TopupsTable({ player }: { player: PlayerRiskDetail }): ReactElement {
  const t = useTranslations();
  const { dateTime, money } = useFormatters();
  const currency = player.balance.currency;
  if (player.topups.length === 0)
    return <p className="text-sm">{t('backoffice.players.noTopups')}</p>;
  return (
    <TablePanel>
      <Table aria-label={t('backoffice.players.topups')} stacked={true}>
        <TableHeader>
          <TableRow>
            <TableHead>{t('common.time')}</TableHead>
            <TableHead>{t('backoffice.players.topupAmount')}</TableHead>
            <TableHead>{t('backoffice.players.topupBalanceAfter')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {player.topups.map((entry) => (
            <TableRow key={entry.createdAt}>
              <TableCell label={t('common.time')}>{dateTime(entry.createdAt)}</TableCell>
              <TableCell label={t('backoffice.players.topupAmount')}>
                {money(entry.amount, currency)}
              </TableCell>
              <TableCell label={t('backoffice.players.topupBalanceAfter')}>
                {money(entry.balanceAfter, currency)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TablePanel>
  );
}

export function PlayerDetail({ playerId }: { playerId: string }): ReactElement {
  const query = usePlayer(playerId);
  if (query.isError) {
    return (
      <QueryError
        onRetry={() => {
          void query.refetch();
        }}
      />
    );
  }
  if (query.isPending) return <Loading />;
  return <Detail player={query.data} />;
}
