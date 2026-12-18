'use client';

import type { RuleChange } from 'contracts';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import {
  Button,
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
import { flatten, useRuleChanges } from './use-backoffice';

function show(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function DiffList({ diff }: { diff: RuleChange['diff'] }): ReactElement {
  const t = useTranslations('backoffice.rules');
  if (diff.length === 0) return <span className="text-muted-foreground">{t('noDiff')}</span>;
  return (
    <ul className="space-y-1">
      {diff.map((entry) => (
        <li key={entry.path} className="flex flex-wrap items-center gap-1">
          <code>{entry.path}</code>
          <del className="text-muted-foreground">{show(entry.before)}</del>
          <span aria-hidden={true}>→</span>
          <ins className="font-semibold no-underline">{show(entry.after)}</ins>
        </li>
      ))}
    </ul>
  );
}

function ChangeRow({ change }: { change: RuleChange }): ReactElement {
  const t = useTranslations();
  const { dateTime } = useFormatters();
  const scope = change.playerId
    ? change.playerId
    : `${String(change.fromVersion ?? '-')} → ${String(change.toVersion ?? '-')}`;
  return (
    <TableRow>
      <TableCell>{dateTime(change.changedAt)}</TableCell>
      <TableCell>{t(`ruleChange.${change.kind}`)}</TableCell>
      <TableCell>{change.actor}</TableCell>
      <TableCell>{scope}</TableCell>
      <TableCell>{change.reason}</TableCell>
      <TableCell>
        <DiffList diff={change.diff} />
      </TableCell>
    </TableRow>
  );
}

/** Audit trail: who changed what, why and when, with each field's before and after. */
export function RuleHistory(): ReactElement {
  const t = useTranslations();
  const query = useRuleChanges();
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
  const changes = flatten(query.data);
  return (
    <div className="space-y-3">
      <TablePanel>
        <Table aria-label={t('backoffice.rules.history')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('common.time')}</TableHead>
              <TableHead>{t('backoffice.rules.change')}</TableHead>
              <TableHead>{t('backoffice.rules.author')}</TableHead>
              <TableHead>{t('backoffice.rules.version')}</TableHead>
              <TableHead>{t('common.reason')}</TableHead>
              <TableHead>{t('backoffice.rules.diff')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {changes.map((change) => (
              <ChangeRow key={change.changeId} change={change} />
            ))}
          </TableBody>
        </Table>
      </TablePanel>
      {changes.length === 0 ? <p>{t('backoffice.rules.noHistory')}</p> : null}
      {query.hasNextPage ? (
        <Button
          variant="outline"
          disabled={query.isFetchingNextPage}
          onClick={() => {
            void query.fetchNextPage();
          }}
        >
          {t('backoffice.rules.loadMore')}
        </Button>
      ) : null}
    </div>
  );
}
