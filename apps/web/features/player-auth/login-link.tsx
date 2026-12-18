'use client';

import { LogIn } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { loginUrl } from './next-path';

/** The header button of a visitor: opens the login page and returns to this page afterwards. */
export function LoginLink(): ReactElement {
  const t = useTranslations('playerLogin');
  const pathname = usePathname();
  return (
    <Link
      href={loginUrl(pathname)}
      className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-bold text-foreground outline-none hover:opacity-90 focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
    >
      <LogIn aria-hidden={true} className="size-4" />
      {t('logIn')}
    </Link>
  );
}
