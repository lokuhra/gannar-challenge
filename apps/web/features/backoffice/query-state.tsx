'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { Button } from 'ui';

/** Loading and error states shared by every back office view; the error offers a retry. */
export function QueryError({ onRetry }: { onRetry: () => void }): ReactElement {
  const t = useTranslations();
  return (
    <div role="alert" className="flex items-center gap-3 text-destructive-text">
      <span>{t('backoffice.loadError')}</span>
      <Button variant="outline" onClick={onRetry}>
        {t('common.retry')}
      </Button>
    </div>
  );
}

export function Loading(): ReactElement {
  const t = useTranslations('common');
  return (
    <p role="status" className="text-muted-foreground">
      {t('loading')}
    </p>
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
