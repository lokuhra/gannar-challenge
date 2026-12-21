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
import { useOddsText } from '../betting/format-odds';
import { totalOdds } from '../betting/slip-math';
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
      <Table aria-label={label} stacked className="ui-wrap">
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

type LimitCheck = DecisionDetail['limitChecks'][number];

/**
 * The checks as shown: the odds range is checked twice under one code (lowest odds against the minimum,
 * then highest against the maximum), so both become one row, failed when either end failed (T171).
 */
function checkRows(
  checks: readonly LimitCheck[],
  text: (code: string, value: string) => string,
): LimitCheck[] {
  const range = (values: string[]): string => [...new Set(values)].join(' – ');
  const odds = checks.filter((check) => check.code === 'ODDS_OUT_OF_RANGE');
  const merged = {
    code: 'ODDS_OUT_OF_RANGE' as const,
    value: range(odds.map((check) => text(check.code, check.value))),
    limit: range(odds.map((check) => text(check.code, check.limit))),
    isPassed: odds.every((check) => check.isPassed),
  };
  return checks.flatMap((check) => {
    if (check.code === 'ODDS_OUT_OF_RANGE') return check === odds[0] ? [merged] : [];
    return [
      { ...check, value: text(check.code, check.value), limit: text(check.code, check.limit) },
    ];
  });
}

function LimitChecksTable({ decision }: { decision: DecisionDetail }): ReactElement {
  const t = useTranslations();
  const { money } = useFormatters();
  const oddsText = useOddsText();
  const { currency } = decision.balanceBefore;
  // Odds look like money ("1.61"), so the code of the check decides, not the shape of the value alone
  const amount = (code: string, value: string): string => {
    if (code === 'ODDS_OUT_OF_RANGE') return oddsText(value);
    return MONEY_PATTERN.test(value) ? money(value, currency) : value;
  };
  const heads = [
    t('backoffice.decisions.check'),
    t('backoffice.decisions.value'),
    t('backoffice.decisions.limit'),
    t('common.status'),
  ] as const;
  return (
    <DataTable label={t('backoffice.decisions.limitChecks')} heads={heads}>
      {checkRows(decision.limitChecks, amount).map((check) => (
        <TableRow key={`${check.code}-${check.limit}`}>
          <TableCell label={heads[0]}>
            {t.has(`limitCheck.${check.code}`)
              ? t(`limitCheck.${check.code}`)
              : t(`reason.${check.code}`)}
          </TableCell>
          <TableCell label={heads[1]}>{check.value}</TableCell>
          <TableCell label={heads[2]}>{check.limit}</TableCell>
          <TableCell label={heads[3]}>
            {check.isPassed ? t('backoffice.decisions.passed') : t('backoffice.decisions.failed')}
          </TableCell>
        </TableRow>
      ))}
    </DataTable>
  );
}

function SignalsTable({ decision }: { decision: DecisionDetail }): ReactElement {
  const t = useTranslations();
  const heads = [
    t('backoffice.rules.signalName'),
    t('backoffice.players.value'),
    t('backoffice.players.threshold'),
    t('backoffice.decisions.score'),
  ] as const;
  return (
    <DataTable label={t('backoffice.decisions.signals')} heads={heads}>
      {decision.signals.length === 0 ? (
        <TableRow>
          <TableCell colSpan={heads.length}>{t('backoffice.players.noSignals')}</TableCell>
        </TableRow>
      ) : (
        decision.signals.map((signal) => (
          <TableRow key={signal.code}>
            <TableCell label={heads[0]}>{t(`signal.${signal.code}`)}</TableCell>
            <TableCell label={heads[1]}>{signal.value}</TableCell>
            <TableCell label={heads[2]}>{signal.threshold}</TableCell>
            <TableCell label={heads[3]}>
              {t('backoffice.players.signalPoints', { points: signal.points })}
            </TableCell>
          </TableRow>
        ))
      )}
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

/** The legs with a key each: a rejected bet may name one market twice, told apart by how often it came. */
function keyed(
  selections: DecisionDetail['selections'],
): { key: string; selection: DecisionDetail['selections'][number] }[] {
  const seen = new Map<string, number>();
  return selections.map((selection) => {
    const id = `${selection.eventId}-${selection.market}`;
    const count = (seen.get(id) ?? 0) + 1;
    seen.set(id, count);
    return { key: `${id}-${String(count)}`, selection };
  });
}

/** Every leg the decision was taken on, numbered, and the combined odds of an accumulator. */
function Legs({ selections }: { selections: DecisionDetail['selections'] }): ReactElement {
  const t = useTranslations();
  const oddsText = useOddsText();
  return (
    <>
      <ol className="list-decimal space-y-1 pl-5">
        {keyed(selections).map(({ key, selection }) => (
          <li key={key}>
            {selection.eventId} · {selection.market}
            {selection.selectionId === undefined ? '' : ` · ${selection.selectionId}`} ·{' '}
            {oddsText(selection.odds)}
            {selection.isLive ? ` · ${t('common.live')}` : ''}
          </li>
        ))}
      </ol>
      {selections.length > 1 ? (
        <p className="font-semibold">
          {t('slip.totalOdds')}:{' '}
          {oddsText(totalOdds(selections.map((selection) => selection.odds)))}
        </p>
      ) : null}
    </>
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
        <Legs selections={decision.selections} />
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
