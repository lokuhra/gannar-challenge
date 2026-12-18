'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { Button, Spinner } from 'ui';

/** Loading and error states shared by every back office view; the error offers a retry. */
export function QueryError({ onRetry }: { onRetry: () => void }): ReactElement {
  const t = useTranslations();
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4 text-destructive-text"
    >
      <span>{t('backoffice.loadError')}</span>
      <Button variant="outline" onClick={onRetry}>
        {t('common.retry')}
      </Button>
    </div>
  );
}

/** The brand spinner of the player front, centred in the page area. */
export function Loading(): ReactElement {
  const t = useTranslations('common');
  return (
    <div className="grid place-items-center py-10">
      <Spinner label={t('loading')} />
    </div>
  );
}

/** "Load more" for cursor pages; hidden when there is no next page. */
export function LoadMore({
  hasNextPage,
  isFetching,
  onClick,
  label,
}: {
  hasNextPage: boolean;
  isFetching: boolean;
  onClick: () => void;
  label: string;
}): ReactElement | null {
  if (!hasNextPage) return null;
  return (
    <Button variant="outline" disabled={isFetching} onClick={onClick}>
      {label}
    </Button>
  );
}
