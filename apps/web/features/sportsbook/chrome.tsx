'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { BallIcon } from '../../components/ball-icon';

const CHIP =
  'inline-flex h-8 items-center rounded-md px-3 text-sm font-semibold outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring';

/** Top sport tabs. Only Football exists (T49 adds more sports), so it is the one, selected, entry. */
export function SportTabs(): ReactElement {
  const t = useTranslations('sportsbook');
  return (
    <nav aria-label={t('sports')} className="rounded-xl bg-card p-1.5">
      <Link
        href="/"
        aria-current="page"
        className="flex h-16 w-20 flex-col items-center justify-center gap-1 rounded-lg bg-primary text-xs font-bold text-foreground outline-none hover:brightness-125 focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
      >
        <BallIcon className="size-6" />
        {t('football')}
      </Link>
    </nav>
  );
}

export interface Crumb {
  label: string;
  href?: string;
}

/** Breadcrumb chips (Home > Football > league > match); the last one is the current page. */
export function Breadcrumb({ items }: { items: readonly Crumb[] }): ReactElement {
  const t = useTranslations('sportsbook');
  return (
    <nav aria-label={t('breadcrumb')}>
      <ol className="flex flex-wrap items-center gap-1.5">
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <li key={item.label}>
              {item.href !== undefined && !last ? (
                <Link
                  href={item.href}
                  className={`${CHIP} bg-card text-foreground hover:bg-secondary`}
                >
                  {item.label}
                </Link>
              ) : (
                // Plain text, not a chip: it goes nowhere (T103)
                <span
                  {...(last ? { 'aria-current': 'page' as const } : {})}
                  className={`${CHIP} ${last ? 'text-brand-300' : 'text-foreground-alt'}`}
                >
                  {item.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
