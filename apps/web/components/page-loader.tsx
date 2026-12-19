'use client';

import { useTranslations } from 'next-intl';
import { use, type ReactElement } from 'react';
import { Spinner } from 'ui';
import { FirstPageContext } from './first-page-context';
import { Wordmark } from './wordmark';

/** Open ring like gannar.com's; it stands still under reduced motion. */
function LoadingRing({ label }: { label: string }): ReactElement {
  return (
    <span role="status" aria-label={label} className="mt-24 size-[70px]">
      <svg
        aria-hidden="true"
        viewBox="0 0 48 48"
        fill="none"
        className="size-full animate-spin text-primary motion-reduce:animate-none"
      >
        <circle
          cx="24"
          cy="24"
          r="21"
          stroke="currentColor"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray="98 34"
        />
      </svg>
      <span className="sr-only">{label}</span>
    </span>
  );
}

/**
 * Loading state of a page (T106). On the first load of the player front it covers everything under the header,
 * like gannar.com; later (another tab, a retry after an error: `first={false}`) it is a spinner in the content,
 * so the page is never blanked while the player is using it.
 */
export function PageLoader({ first = true }: { first?: boolean }): ReactElement {
  const t = useTranslations('common');
  const firstPage = use(FirstPageContext);
  if (!first || !firstPage) {
    return (
      <div className="grid place-items-center py-20">
        <Spinner label={t('loading')} />
      </div>
    );
  }
  return (
    <div
      data-page-loader
      className="fixed inset-x-0 bottom-0 top-[var(--player-top)] z-30 flex flex-col items-center justify-center bg-card"
    >
      <span data-loader-logo aria-hidden={true}>
        <Wordmark label={t('appName')} className="h-auto w-[280px] max-w-[70vw] text-foreground" />
      </span>
      <LoadingRing label={t('loading')} />
    </div>
  );
}
