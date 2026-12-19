'use client';

import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';

/** The desktop panel, or on a phone the button that opens the sheet (see `SportsbookFrame`). */
export const SLIP_ID = 'bet-slip';

/** Keyboard shortcut to the bet slip: out of sight until it has focus (T118). */
export function SlipSkipLink(): ReactElement {
  const t = useTranslations('slip');
  return (
    <a
      href={`#${SLIP_ID}`}
      className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-bold focus:text-foreground"
    >
      {t('skipTo')}
    </a>
  );
}
