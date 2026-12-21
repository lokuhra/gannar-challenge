'use client';

import { CircleAlert, CircleCheck, CircleHelp } from 'lucide-react';
import { RISK_LEVELS, type Overview } from 'contracts';
import { useTranslations } from 'next-intl';
import type { ReactElement, ReactNode } from 'react';
import {
  Card,
  CardBody,
  LiveDot,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TablePanel,
  TableRow,
} from 'ui';
import { DecisionsTable } from './decisions-table';
import { useFormatters } from './format';
import { Loading, QueryError } from './query-state';
import { SimulationPanel } from '../simulation/simulation-panel';
import { useOverview } from './use-backoffice';

function Figure({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <Card>
      <CardBody>
        <dl>
          <div>
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="text-2xl font-extrabold">{children}</dd>
          </div>
        </dl>
      </CardBody>
    </Card>
  );
}

const STATUS = {
  OK: { icon: CircleCheck, key: 'reconciliationOk', color: 'text-risk-low' },
  MISMATCH: { icon: CircleAlert, key: 'reconciliationMismatch', color: 'text-risk-blocked' },
  UNKNOWN: { icon: CircleHelp, key: 'reconciliationUnknown', color: 'text-muted-foreground' },
} as const;

function CountTable({
  label,
  head,
  rows,
  empty,
}: {
  label: string;
  head: string;
  rows: { key: string; label: string; count: number }[];
  /** Said in place of the rows when there are none (T171). */
  empty?: string;
}): ReactElement {
  const t = useTranslations();
  const { number } = useFormatters();
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-bold">{label}</h2>
      <TablePanel>
        <Table aria-label={label}>
          <TableHeader>
            <TableRow>
              <TableHead>{head}</TableHead>
              <TableHead>{t('backoffice.overview.count')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && empty !== undefined ? (
              <TableRow>
                <TableCell colSpan={2}>{empty}</TableCell>
              </TableRow>
            ) : null}
            {rows.map((row) => (
              <TableRow key={row.key}>
                <TableCell>{row.label}</TableCell>
                <TableCell>{number(row.count)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TablePanel>
    </section>
  );
}

function Figures({ data }: { data: Overview }): ReactElement {
  const t = useTranslations();
  const { number } = useFormatters();
  const status = STATUS[data.reconciliationStatus];
  const StatusIcon = status.icon;
  const known: ReadonlySet<string> = new Set(RISK_LEVELS);
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Figure label={t('backoffice.overview.requestsPerSecond')}>
          {number(data.requestsPerSecond, 1)}
        </Figure>
        <Figure label={t('backoffice.overview.acceptedLastMinute')}>
          {number(data.acceptedLastMinute)}
        </Figure>
        <Figure label={t('backoffice.overview.rejectedLastMinute')}>
          {number(data.rejectedLastMinute)}
        </Figure>
        <Figure label={t('backoffice.overview.p99')}>
          {t('backoffice.overview.milliseconds', { value: number(data.p99Ms, 1) })}
        </Figure>
        <Figure label={t('backoffice.overview.reconciliation')}>
          <span className={`inline-flex items-center gap-2 text-lg ${status.color}`}>
            <StatusIcon aria-hidden={true} className="size-5" />
            {t(`backoffice.overview.${status.key}`)}
          </span>
        </Figure>
        <Figure label={t('backoffice.overview.deadLetters')}>{number(data.deadLetterCount)}</Figure>
        <Figure label={t('backoffice.overview.activeRuleSet')}>{data.activeRuleSetVersion}</Figure>
        <Figure label={t('backoffice.overview.instances')}>{data.instances}</Figure>
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CountTable
          label={t('backoffice.overview.playersByLevel')}
          head={t('common.level')}
          rows={Object.entries(data.playersByLevel).map(([level, count]) => ({
            key: level,
            label: known.has(level) ? t(`riskLevel.${level as 'LOW'}`) : level,
            count,
          }))}
        />
        <CountTable
          label={t('backoffice.overview.rejectionsByReason')}
          head={t('common.reason')}
          empty={t('backoffice.overview.noRejections')}
          rows={Object.entries(data.rejectionsByReason).map(([code, count]) => ({
            key: code,
            label: t.has(`reason.${code}`) ? t(`reason.${code}`) : code,
            count,
          }))}
        />
      </div>
    </div>
  );
}

/** Live overview: figures from `/overview`, kept current by the SSE stream (spec 004). */
export function OverviewPage(): ReactElement {
  const t = useTranslations();
  const { query, liveDecisions } = useOverview();
  return (
    <section className="space-y-6">
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-extrabold">{t('backoffice.overview.title')}</h1>
        <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
          <LiveDot label={t('backoffice.overview.liveStream')} />
          {t('backoffice.overview.liveStream')}
        </span>
      </div>
      {query.isError && !query.data ? (
        <QueryError
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : query.data ? (
        <Figures data={query.data} />
      ) : (
        <Loading />
      )}
      <SimulationPanel />
      <section className="space-y-2">
        <h2 className="text-lg font-bold">{t('backoffice.overview.liveDecisions')}</h2>
        {liveDecisions.length === 0 ? (
          <p className="text-muted-foreground">{t('backoffice.overview.noLiveDecisions')}</p>
        ) : (
          <DecisionsTable
            label={t('backoffice.overview.liveDecisions')}
            decisions={liveDecisions}
          />
        )}
      </section>
    </section>
  );
}
