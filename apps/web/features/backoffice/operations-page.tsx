'use client';

import { OPERATIONS_STAGES, type OperationsView } from 'contracts';
import { useTranslations } from 'next-intl';
import type { ReactElement, ReactNode } from 'react';
import {
  Badge,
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
import { useFormatters } from './format';
import { Loading, QueryError } from './query-state';
import { RateChart } from './rate-chart';
import { useOperations } from './use-backoffice';

function Section({ title, children }: { title: string; children: ReactElement }): ReactElement {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-bold">{title}</h2>
      {children}
    </section>
  );
}

function RateSection({ data }: { data: OperationsView }): ReactElement {
  const t = useTranslations('backoffice.operations');
  const { number } = useFormatters();
  const last = data.requestsPerSecond.at(-1)?.perSecond ?? 0;
  const peak = Math.max(0, ...data.requestsPerSecond.map((point) => point.perSecond));
  const description = t('rateSummary', { peak: number(peak, 1), last: number(last, 1) });
  return (
    <Section title={t('rateChart')}>
      <Card>
        <CardBody>
          <RateChart
            points={data.requestsPerSecond}
            label={`${t('rateChart')} (${t('lastMinutes', { minutes: data.windowSeconds / 60 })})`}
            description={description}
          />
          <p className="text-sm text-muted-foreground">{description}</p>
        </CardBody>
      </Card>
    </Section>
  );
}

function StagesTable({ data }: { data: OperationsView }): ReactElement {
  const t = useTranslations('backoffice.operations');
  const { number } = useFormatters();
  const byStage = new Map(data.stages.map((row) => [row.stage, row]));
  return (
    <Section title={t('latencyByStage')}>
      <TablePanel>
        <Table aria-label={t('latencyByStage')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('stageName')}</TableHead>
              <TableHead>{t('requests')}</TableHead>
              <TableHead>{t('percentile', { p: 50 })}</TableHead>
              <TableHead>{t('percentile', { p: 95 })}</TableHead>
              <TableHead>{t('percentile', { p: 99 })}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {OPERATIONS_STAGES.map((stage) => {
              const row = byStage.get(stage);
              return (
                <TableRow key={stage}>
                  <TableCell>{t(`stage.${stage}`)}</TableCell>
                  <TableCell>{number(row?.count ?? 0)}</TableCell>
                  <TableCell>{number(row?.p50Ms ?? 0, 1)}</TableCell>
                  <TableCell>{number(row?.p95Ms ?? 0, 1)}</TableCell>
                  <TableCell>{number(row?.p99Ms ?? 0, 1)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TablePanel>
    </Section>
  );
}

function ReasonsTable({ data }: { data: OperationsView }): ReactElement {
  const t = useTranslations();
  const { number } = useFormatters();
  const rows = Object.entries(data.rejectionsByReason).sort((a, b) => b[1] - a[1]);
  return (
    <Section title={t('backoffice.operations.rejectionsByReason')}>
      <TablePanel>
        <Table aria-label={t('backoffice.operations.rejectionsByReason')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('common.reason')}</TableHead>
              <TableHead>{t('backoffice.overview.count')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={2}>{t('backoffice.operations.noRejections')}</TableCell>
              </TableRow>
            ) : (
              rows.map(([code, count]) => (
                <TableRow key={code}>
                  <TableCell>{t.has(`reason.${code}`) ? t(`reason.${code}`) : code}</TableCell>
                  <TableCell>{number(count)}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </TablePanel>
    </Section>
  );
}

/** An empty table says so instead of showing its headers alone (T171). */
function EmptyRow({ span }: { span: number }): ReactElement {
  const t = useTranslations('common');
  return (
    <TableRow>
      <TableCell colSpan={span}>{t('empty')}</TableCell>
    </TableRow>
  );
}

type Item = OperationsView['worst'][number];

function WorstTable({ data }: { data: OperationsView }): ReactElement {
  const t = useTranslations();
  const { number, dateTime } = useFormatters();
  const columns: { key: string; label: string; cell: (item: Item) => ReactNode }[] = [
    { key: 'time', label: t('common.time'), cell: (item) => dateTime(item.createdAt) },
    { key: 'player', label: t('common.player'), cell: (item) => item.playerId },
    {
      key: 'decision',
      label: t('backoffice.decisions.decision'),
      cell: (item) => t(`decision.${item.decision}`),
    },
    {
      key: 'reason',
      label: t('common.reason'),
      cell: (item) => item.reasonCodes.map((code) => t(`reason.${code}`)).join(', ') || '-',
    },
    {
      key: 'why',
      label: t('backoffice.operations.explanation'),
      cell: (item) => (
        <span className="flex flex-wrap items-center gap-1">
          <Badge>{t(`riskLevel.${item.riskLevel}`)}</Badge>
          {item.topSignals.map((code) => (
            <Badge key={code}>{t(`signal.${code}`)}</Badge>
          ))}
        </span>
      ),
    },
    {
      key: 'ms',
      label: t('backoffice.operations.totalMs'),
      cell: (item) => number(item.totalMs, 1),
    },
  ];
  return (
    <Section title={t('backoffice.operations.slowest')}>
      <TablePanel>
        <Table stacked aria-label={t('backoffice.operations.slowest')}>
          <TableHeader>
            <TableRow>
              {columns.map((column) => (
                <TableHead key={column.key}>{column.label}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.worst.length === 0 ? <EmptyRow span={columns.length} /> : null}
            {data.worst.map((item) => (
              <TableRow key={item.decisionId}>
                {columns.map((column) => (
                  <TableCell key={column.key}>{column.cell(item)}</TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TablePanel>
    </Section>
  );
}

/** Live operations (T64): last five minutes of the decision log, refreshed every few seconds. */
export function OperationsPage(): ReactElement {
  const t = useTranslations('backoffice.operations');
  const query = useOperations();
  return (
    <section className="space-y-6">
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-extrabold">{t('title')}</h1>
        <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
          <LiveDot label={t('live')} />
          {t('live')}
        </span>
      </div>
      <p className="text-sm text-muted-foreground">{t('intro')}</p>
      {query.isError && !query.data ? (
        <QueryError
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : query.data ? (
        <div className="space-y-6">
          <RateSection data={query.data} />
          <StagesTable data={query.data} />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <ReasonsTable data={query.data} />
          </div>
          <WorstTable data={query.data} />
        </div>
      ) : (
        <Loading />
      )}
    </section>
  );
}
