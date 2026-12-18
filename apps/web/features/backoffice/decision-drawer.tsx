'use client';

import { MONEY_PATTERN, type DecisionDetail } from 'contracts';
import { useTranslations } from 'next-intl';
import type { ReactElement, ReactNode } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TablePanel,
  TableRow,
} from 'ui';
import { useFormatters } from './format';
import { LevelBadge } from './level-badge';
import { Loading, QueryError } from './query-state';
import { useDecision } from './use-backoffice';

function Block({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <section className="space-y-2">
      <h3 className="text-base font-bold">{title}</h3>
      {children}
    </section>
  );
}

function Term({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="font-semibold">{children}</dd>
    </div>
  );
}

function Facts({ decision }: { decision: DecisionDetail }): ReactElement {
  const t = useTranslations();
  const { money, dateTime } = useFormatters();
  const { currency } = decision.balanceBefore;
  return (
    <dl className="grid grid-cols-2 gap-3">
      <Term label={t('backoffice.decisions.decision')}>{t(`decision.${decision.decision}`)}</Term>
      <Term label={t('common.level')}>
        <LevelBadge level={decision.riskLevel} />
      </Term>
      <Term label={t('backoffice.decisions.score')}>{decision.score}</Term>
      <Term label={t('backoffice.decisions.ruleSetVersion')}>{decision.ruleSetVersion}</Term>
      <Term label={t('backoffice.decisions.requestsForPlayer')}>
        {decision.requestCountForPlayer}
      </Term>
      <Term label={t('common.time')}>{dateTime(decision.createdAt)}</Term>
      <Term label={t('common.stake')}>{money(decision.stake, currency)}</Term>
      <Term label={t('backoffice.decisions.payout')}>
        {money(decision.potentialPayout, currency)}
      </Term>
    </dl>
  );
}

function DataTable({
  label,
  heads,
  children,
}: {
  label: string;
  heads: readonly string[];
  children: ReactNode;
}): ReactElement {
  return (
    <TablePanel>
      <Table aria-label={label}>
        <TableHeader>
          <TableRow>
            {heads.map((head) => (
              <TableHead key={head}>{head}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>{children}</TableBody>
      </Table>
    </TablePanel>
  );
}

function LimitChecksTable({ decision }: { decision: DecisionDetail }): ReactElement {
  const t = useTranslations();
  const { money } = useFormatters();
  const { currency } = decision.balanceBefore;
  const amount = (value: string): string =>
    MONEY_PATTERN.test(value) ? money(value, currency) : value;
  return (
    <DataTable
      label={t('backoffice.decisions.limitChecks')}
      heads={[
        t('backoffice.decisions.check'),
        t('backoffice.decisions.value'),
        t('backoffice.decisions.limit'),
        t('common.status'),
      ]}
    >
      {decision.limitChecks.map((check) => (
        <TableRow key={check.code}>
          <TableCell>
            {t.has(`limitCheck.${check.code}`)
              ? t(`limitCheck.${check.code}`)
              : t(`reason.${check.code}`)}
          </TableCell>
          <TableCell>{amount(check.value)}</TableCell>
          <TableCell>{amount(check.limit)}</TableCell>
          <TableCell>
            {check.isPassed ? t('backoffice.decisions.passed') : t('backoffice.decisions.failed')}
          </TableCell>
        </TableRow>
      ))}
    </DataTable>
  );
}

function SignalsTable({ decision }: { decision: DecisionDetail }): ReactElement {
  const t = useTranslations();
  return (
    <DataTable
      label={t('backoffice.decisions.signals')}
      heads={[
        t('backoffice.rules.signalName'),
        t('backoffice.players.value'),
        t('backoffice.players.threshold'),
        t('backoffice.decisions.score'),
      ]}
    >
      {decision.signals.map((signal) => (
        <TableRow key={signal.code}>
          <TableCell>{t(`signal.${signal.code}`)}</TableCell>
          <TableCell>{signal.value}</TableCell>
          <TableCell>{signal.threshold}</TableCell>
          <TableCell>{t('backoffice.players.signalPoints', { points: signal.points })}</TableCell>
        </TableRow>
      ))}
    </DataTable>
  );
}

function TimingsTable({ decision }: { decision: DecisionDetail }): ReactElement {
  const t = useTranslations();
  const { timings } = decision;
  const rows = [
    ['parseMs', timings.parseMs],
    ['riskMs', timings.riskMs],
    ['dbMs', timings.dbMs],
    ['totalMs', timings.totalMs],
  ] as const;
  return (
    <TablePanel>
      <Table aria-label={t('backoffice.decisions.stageTimings')}>
        <TableBody>
          {rows.map(([key, value]) => (
            <TableRow key={key}>
              <TableCell>{t(`backoffice.decisions.${key}`)}</TableCell>
              <TableCell>{t('backoffice.overview.milliseconds', { value })}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TablePanel>
  );
}

function Explanation({ decision }: { decision: DecisionDetail }): ReactElement {
  const t = useTranslations();
  return (
    <div className="space-y-5">
      <Facts decision={decision} />
      <Block title={t('backoffice.decisions.limitChecks')}>
        <LimitChecksTable decision={decision} />
      </Block>
      <Block title={t('backoffice.decisions.signals')}>
        <SignalsTable decision={decision} />
      </Block>
      <Block title={t('backoffice.decisions.stageTimings')}>
        <TimingsTable decision={decision} />
      </Block>
      <Block title={t('backoffice.decisions.selections')}>
        <ul className="space-y-1">
          {decision.selections.map((selection) => (
            <li key={`${selection.eventId}-${selection.market}`}>
              {selection.eventId} · {selection.market} · {selection.odds}
              {selection.isLive ? ` · ${t('common.live')}` : ''}
            </li>
          ))}
        </ul>
      </Block>
    </div>
  );
}

/** Right-hand drawer with the full explanation of one decision (spec 004, CA-9 of spec 002). */
export function DecisionDrawer({
  decisionId,
  onClose,
}: {
  decisionId: string | null;
  onClose: () => void;
}): ReactElement {
  const t = useTranslations();
  const query = useDecision(decisionId);
  return (
    <Dialog
      open={decisionId !== null}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
    >
      <DialogContent
        closeLabel={t('common.close')}
        className="left-auto right-0 top-0 h-full max-w-xl grid-cols-1 translate-x-0 translate-y-0 overflow-y-auto rounded-none"
      >
        <DialogTitle>{t('backoffice.decisions.explanation')}</DialogTitle>
        <DialogDescription>{decisionId ?? ''}</DialogDescription>
        {query.isError ? (
          <QueryError
            onRetry={() => {
              void query.refetch();
            }}
          />
        ) : query.data ? (
          <Explanation decision={query.data} />
        ) : (
          <Loading />
        )}
      </DialogContent>
    </Dialog>
  );
}
