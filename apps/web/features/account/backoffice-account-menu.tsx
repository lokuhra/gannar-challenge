'use client';

import { ChevronDown, LogOut, UserRound } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from 'ui';
import { LOGIN_PATH } from '../../lib/constants';
import { useMe } from '../backoffice/use-backoffice';

/** Account menu of the back office: username, role (operator or viewer) and Sign out. */
export function BackofficeAccountMenu(): ReactElement {
  const t = useTranslations();
  const router = useRouter();
  const me = useMe();

  async function signOut(): Promise<void> {
    await fetch('/api/backoffice/auth/logout', { method: 'POST' });
    router.push(LOGIN_PATH);
    router.refresh();
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t('account.operatorMenu')}
        className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-box px-2 text-foreground outline-none hover:bg-secondary focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
      >
        <span className="grid size-7 place-items-center rounded-full bg-secondary">
          <UserRound aria-hidden={true} className="size-4" />
        </span>
        <ChevronDown aria-hidden={true} className="size-4 text-foreground-alt" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-64">
        <div className="px-3 py-2">
          <p className="text-xs text-muted-foreground">{t('account.signedInAs')}</p>
          <p className="font-bold">{me.data?.username ?? '—'}</p>
          <p className="text-sm text-foreground-alt">{me.data ? t(`role.${me.data.role}`) : '—'}</p>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            void signOut();
          }}
        >
          <LogOut aria-hidden={true} className="size-4" />
          {t('nav.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
