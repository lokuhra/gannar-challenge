'use client';

import type { DecisionSummary } from 'contracts';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import {
  Badge,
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

/** Decisions as rows: outcome, reason codes (localized), level at decision time and the stake. */
export function DecisionsTable({
  label,
  decisions,
  renderAction,
}: {
  label: string;
  decisions: readonly DecisionSummary[];
  renderAction?: (decision: DecisionSummary) => ReactElement;
}): ReactElement {
  const t = useTranslations();
  const { money, dateTime } = useFormatters();
  return (
    <TablePanel>
      <Table stacked aria-label={label}>
        <TableHeader>
          <TableRow>
            <TableHead>{t('common.time')}</TableHead>
            <TableHead>{t('common.player')}</TableHead>
            <TableHead>{t('backoffice.decisions.decision')}</TableHead>
            <TableHead>{t('common.reason')}</TableHead>
            <TableHead>{t('common.level')}</TableHead>
            <TableHead>{t('common.stake')}</TableHead>
            {renderAction ? (
              <TableHead>
                <span className="sr-only">{t('backoffice.decisions.explanation')}</span>
              </TableHead>
            ) : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {decisions.map((decision) => (
            <TableRow key={decision.decisionId}>
              <TableCell label={t('common.time')}>{dateTime(decision.createdAt)}</TableCell>
              <TableCell label={t('common.player')}>{decision.playerId}</TableCell>
              <TableCell label={t('backoffice.decisions.decision')}>
                <Badge>{t(`decision.${decision.decision}`)}</Badge>
              </TableCell>
              <TableCell label={t('common.reason')}>
                {decision.reasonCodes.length === 0
                  ? t('common.none')
                  : decision.reasonCodes.map((code) => t(`reason.${code}`)).join(' · ')}
              </TableCell>
              <TableCell label={t('common.level')}>
                <LevelBadge level={decision.riskLevel} />
              </TableCell>
              <TableCell label={t('common.stake')}>
                {money(decision.stake, decision.currency)}
              </TableCell>
              {renderAction ? (
                <TableCell label={t('backoffice.decisions.explanation')}>
                  {renderAction(decision)}
                </TableCell>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TablePanel>
  );
}
